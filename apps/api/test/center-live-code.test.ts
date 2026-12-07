import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TenantContext, type RequestActor } from '../src/infra/tenancy/tenant-context'
import type { AttendanceEvents } from '../src/modules/attendance/attendance.events'
import { AttendanceService } from '../src/modules/attendance/attendance.service'
import { LIVE_STEP_SECONDS, liveCode, liveTiming, parseLiveCode, verifyLiveCode } from '../src/modules/attendance/center-code'
import { CenterService } from '../src/modules/center/center.service'
import { TenantsService } from '../src/modules/tenants/tenants.service'
import { DB_AVAILABLE, TestContext } from './helpers'
import { notificationsStub } from './stubs'

/**
 * The center's live check-in code (Жавохир, хвосты ТЗ 03.11 и находки 23.11; ТЗ 18.11, 12.3; center-code.ts): a code on
 * the center's screen that changes every 20 seconds instead of the standing poster code. Accepted in the current and the
 * previous step only, signed with the center's current key; «Сменить код» voids every code shown; the poster code works
 * while the center still allows it; without the server key everything works as before.
 */
const KEY = 'test-center-code-key-test-center-code-key'
const at = (step: number, offsetSec = 0) => new Date((step * LIVE_STEP_SECONDS + offsetSec) * 1000)

describe('center live code: format and steps', () => {
  const center = { id: 'cmcenter0000000000000001', checkInKeyVersion: 0 }
  const step = 90_000_000

  it('changes every 20 seconds, lives for the current and the previous step', () => {
    const code = liveCode(KEY, center, at(step, 3))
    expect(code).toMatch(/^cmcenter0000000000000001\.90000000\.[0-9a-f]{12}$/)
    expect(liveCode(KEY, center, at(step, 19))).toBe(code)
    expect(liveCode(KEY, center, at(step + 1))).not.toBe(code)
    const parsed = parseLiveCode(code)!
    expect(verifyLiveCode(KEY, center, parsed, at(step, 10))).toBe(true)
    expect(verifyLiveCode(KEY, center, parsed, at(step + 1, 19))).toBe(true)
    // Two steps later (40 s at most) — dead; a code from the future — not accepted either
    expect(verifyLiveCode(KEY, center, parsed, at(step + 2))).toBe(false)
    expect(verifyLiveCode(KEY, center, parsed, at(step - 1, 19))).toBe(false)
  })

  it('a forged or foreign signature, another center, another key version or server key — refused', () => {
    const code = liveCode(KEY, center, at(step))
    const parsed = parseLiveCode(code)!
    expect(verifyLiveCode(KEY, center, { ...parsed, mac: '0'.repeat(12) }, at(step))).toBe(false)
    expect(verifyLiveCode(KEY, { ...center, id: 'cmcenter0000000000000002' }, parsed, at(step))).toBe(false)
    expect(verifyLiveCode(KEY, { ...center, checkInKeyVersion: 1 }, parsed, at(step))).toBe(false)
    expect(verifyLiveCode(`${KEY}-other`, center, parsed, at(step))).toBe(false)
    // The step is part of the signature: moving it forward does not extend a code's life
    expect(verifyLiveCode(KEY, center, { ...parsed, step: step + 1 }, at(step + 1))).toBe(false)
  })

  it('a standing poster code is never read as a live one; the live code does not carry it', () => {
    expect(parseLiveCode('AbCdEfGhIjKlMnOpQrStUv')).toBeNull()
    expect(parseLiveCode('poster-code')).toBeNull()
    expect(parseLiveCode('a.b.c')).toBeNull()
  })

  it('the screen learns when to refresh and when the code stops being accepted', () => {
    expect(liveTiming(at(step, 5))).toEqual({ expiresAt: at(step + 2), refreshInSec: 15 })
    expect(liveTiming(at(step, 0)).refreshInSec).toBe(20)
  })
})

describe.skipIf(!DB_AVAILABLE)('center live code: check-in look-up', () => {
  const ctx = new TestContext()
  const events = { publish: async () => undefined } as unknown as AttendanceEvents
  const tenants = () => new TenantsService(ctx.prisma, ctx.env)
  const attendance = (key?: string) => new AttendanceService(ctx.prisma, ctx.audit, events, tenants(), ctx.subscriptions, notificationsStub, { ...ctx.env, CENTER_CODE_KEY: key })
  beforeAll(() => ctx.connect())
  afterAll(() => ctx.close())

  const status = (p: Promise<unknown>) => p.then(() => 200, (e: { code?: string; getStatus?: () => number; message?: string }) => (e.getStatus ? `${e.getStatus()} ${e.code}` : `error ${e.message}`))

  async function center(label: string) {
    const t = await ctx.makeTenant(label)
    const row = await TenantContext.system(() => ctx.prisma.client.center.update({ where: { id: t.center.id }, data: { checkInCode: `poster-${t.tenantId}` } }), { tenantId: t.tenantId })
    const admin = await TenantContext.system(() => ctx.prisma.client.user.create({ data: { tenantId: t.tenantId, login: `live-${t.tenantId.slice(-8)}`, displayName: 'Admin', roles: ['CENTER_ADMIN'], centerId: t.center.id } }), { tenantId: t.tenantId })
    const actor: RequestActor = { id: admin.id, roles: ['CENTER_ADMIN'], centerId: t.center.id }
    return { t, row, actor }
  }

  it('the screen code is accepted, the poster code too while allowed; without the server key — as before', async () => {
    const { t, row, actor } = await center('live-a')
    const service = attendance(KEY)
    const centers = new CenterService(ctx.prisma, ctx.audit, service, notificationsStub)
    await TenantContext.forTenant(t.tenantId, async () => {
      const live = await centers.liveQr(t.tenantId, actor)
      expect(live).toMatchObject({ stepSec: 20 })
      expect(live.url).toContain(`/attend/c/${encodeURIComponent(live.code)}`)
      expect(JSON.stringify(live)).not.toContain(KEY)
      expect(JSON.stringify(live)).not.toContain(row.checkInCode!)

      expect(await service.describeCenterCode(live.code)).toMatchObject({ center: { id: row.id } })
      expect(await service.describeCenterCode(row.checkInCode!)).toMatchObject({ center: { id: row.id } })

      // Without the server key: no live codes, the poster works as before
      const off = attendance(undefined)
      expect(await status(off.describeCenterCode(live.code))).toBe('404 center_code_invalid')
      expect(await off.describeCenterCode(row.checkInCode!)).toMatchObject({ center: { id: row.id } })
      expect(await status(new CenterService(ctx.prisma, ctx.audit, off, notificationsStub).liveQr(t.tenantId, actor))).toBe('409 center_live_code_off')
    })
  })

  it('an old screen code, a foreign center\'s code and codes shown before «Сменить код» — refused', async () => {
    const a = await center('live-b')
    const b = await center('live-c')
    const service = attendance(KEY)
    const old = liveCode(KEY, a.row, new Date(Date.now() - 3 * LIVE_STEP_SECONDS * 1000))
    // A's signature with B's id
    const signed = parseLiveCode(liveCode(KEY, a.row, new Date()))!
    const forged = `${b.row.id}.${signed.step}.${signed.mac}`
    await TenantContext.forTenant(a.t.tenantId, async () => {
      expect(await status(service.describeCenterCode(old))).toBe('404 center_code_invalid')
      expect(await status(service.describeCenterCode(forged))).toBe('404 center_code_invalid')
    })

    const centers = new CenterService(ctx.prisma, ctx.audit, service, notificationsStub)
    await TenantContext.forTenant(a.t.tenantId, async () => {
      const shown = await centers.liveQr(a.t.tenantId, a.actor)
      expect(await service.describeCenterCode(shown.code)).toMatchObject({ center: { id: a.row.id } })
      await centers.rotateQr(a.t.tenantId, a.actor)
      expect(await status(service.describeCenterCode(shown.code))).toBe('404 center_code_invalid')
      expect(await status(service.describeCenterCode(a.row.checkInCode!))).toBe('404 center_code_invalid')
      const fresh = await centers.liveQr(a.t.tenantId, a.actor)
      expect(await service.describeCenterCode(fresh.code)).toMatchObject({ center: { id: a.row.id } })
    })
  })

  it('a center that no longer accepts posters: the poster code is refused everywhere, the screen code works', async () => {
    const { t, row, actor } = await center('live-d')
    const service = attendance(KEY)
    await TenantContext.system(() => ctx.prisma.client.center.update({ where: { id: row.id }, data: { checkInStaticAllowed: false } }), { tenantId: t.tenantId })
    const student = await ctx.makeStudent(t.tenantId)
    await TenantContext.forTenant(t.tenantId, async () => {
      expect(await status(service.describeCenterCode(row.checkInCode!))).toBe('404 center_code_invalid')
      await expect(service.centerOptions(row.checkInCode!, student.id)).rejects.toMatchObject({ code: 'not_found' })
      expect(await service.centerCheckIn(row.checkInCode!, student.id, { sessionId: 'x' }, {})).toEqual({ ok: false, reason: 'invalid-code' })

      const live = await new CenterService(ctx.prisma, ctx.audit, service, notificationsStub).liveQr(t.tenantId, actor)
      expect(await service.describeCenterCode(live.code)).toMatchObject({ center: { id: row.id } })
      expect(await service.centerOptions(live.code, student.id)).toMatchObject({ center: { id: row.id } })
    })
  })
})
