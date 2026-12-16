import 'reflect-metadata'
import type { ExecutionContext } from '@nestjs/common'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AppError } from '../src/common/errors'
import { isAuthThrottled } from '../src/common/decorators'
import { AppThrottlerGuard } from '../src/common/guards'
import { throttlers } from '../src/common/throttlers'
import { RedisService } from '../src/infra/redis/redis.service'
import { TenantContext } from '../src/infra/tenancy/tenant-context'
import { AccountService, failureAddress } from '../src/modules/auth/account.service'
import { MfaService } from '../src/modules/auth/mfa.service'
import { AuthController } from '../src/modules/auth/auth.controller'
import { AuthService } from '../src/modules/auth/auth.service'
import type { TokenService } from '../src/modules/auth/token.service'
import { ManageController } from '../src/modules/manage/manage.controller'
import { NotificationsController } from '../src/modules/notifications/notifications.controller'
import { DB_AVAILABLE, TestContext, testEnv } from './helpers'
import { notificationsStub, mfaStub } from './stubs'

const meta = { ip: '127.0.0.1', userAgent: 'vitest' }
const route = (cls: new (...a: never[]) => unknown, name: string) => ({ getHandler: () => (cls.prototype as Record<string, unknown>)[name], getClass: () => cls }) as unknown as ExecutionContext

describe('Ж1: the strict sign-in limit counts sign-in routes only, per client, never per phone typed in the body', () => {
  it('applies to sign-in, codes and registration, not to the workspace (which used to throw people out)', () => {
    for (const name of ['login', 'register', 'google', 'requestOtp', 'verifyOtp']) expect(isAuthThrottled(route(AuthController, name))).toBe(true)
    expect(isAuthThrottled(route(ManageController, 'mine'))).toBe(false)
    expect(isAuthThrottled(route(NotificationsController, 'list'))).toBe(false)
  })

  it('keys a visitor by address whatever phone the body names, and a signed-in user by account', async () => {
    const guard = Object.create(AppThrottlerGuard.prototype) as AppThrottlerGuard
    const tracker = (req: Record<string, unknown>) => (guard as unknown as { getTracker: (r: Record<string, unknown>) => Promise<string> }).getTracker(req)
    expect(await tracker({ ip: '10.0.0.7', body: { phone: '+998901111111' } })).toBe('ip:10.0.0.7')
    expect(await tracker({ ip: '10.0.0.7', body: { phone: '+998902222222' } })).toBe('ip:10.0.0.7')
    expect(await tracker({ ip: '10.0.0.7', actor: { id: 'u-1' } })).toBe('u:u-1')
  })

  it('on the sign-in routes counts by address even with a token attached (security review 10.11 №2)', async () => {
    const guard = Object.create(AppThrottlerGuard.prototype) as AppThrottlerGuard
    const tracker = (req: Record<string, unknown>, ctx: ExecutionContext) => (guard as unknown as { getTracker: (r: Record<string, unknown>, c: ExecutionContext) => Promise<string> }).getTracker(req, ctx)
    for (const name of ['register', 'requestOtp', 'verifyOtp', 'resetPassword']) {
      expect(await tracker({ ip: '10.0.0.7', actor: { id: 'u-1' } }, route(AuthController, name))).toBe('ip:10.0.0.7')
    }
    // Password sign-in: by address and login together, a token changes nothing (№75: a center's Wi-Fi is one address).
    expect(await tracker({ ip: '10.0.0.7', actor: { id: 'u-1' }, body: { login: 'Aziz' } }, route(AuthController, 'login'))).toBe(await tracker({ ip: '10.0.0.7', body: { login: ' aziz ' } }, route(AuthController, 'login')))
    expect(await tracker({ ip: '10.0.0.7', body: { login: 'aziz' } }, route(AuthController, 'login'))).toMatch(/^ip:10\.0\.0\.7:login:/)
    // Changing one's own password needs a session: counted per account (№75).
    expect(await tracker({ ip: '10.0.0.7', actor: { id: 'u-1' } }, route(AuthController, 'changePassword'))).toBe('u:u-1')
    expect(await tracker({ ip: '10.0.0.7', actor: { id: 'u-1' } }, route(ManageController, 'mine'))).toBe('u:u-1')
  })
})

describe('Ж3: a Google token is accepted only when it was issued to our app', () => {
  afterEach(() => vi.unstubAllGlobals())
  const accounts = { loginWithGoogle: vi.fn(async () => ({ ok: true })) } as unknown as AccountService
  const service = (clientId?: string) => new AuthService({} as never, {} as never, {} as unknown as TokenService, {} as never, accounts, testEnv({ NODE_ENV: 'test', GOOGLE_CLIENT_ID: clientId ?? '' }), mfaStub)
  const tokeninfo = (aud: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ sub: 'g-1', email: 'a@b.uz', email_verified: true, name: 'A', aud }), { status: 200 })))

  it('refuses a token issued to another Google app', async () => {
    tokeninfo('someone-elses-app.apps.googleusercontent.com')
    await expect(service('ilmora.apps.googleusercontent.com').authenticateGoogle('t', { idToken: 'real-token' }, meta)).rejects.toMatchObject({ code: 'google_client_mismatch' })
    expect(accounts.loginWithGoogle).not.toHaveBeenCalled()
  })

  it('turns Google sign-in off when the server has no client id, instead of accepting any token', async () => {
    tokeninfo('anything')
    await expect(service().authenticateGoogle('t', { idToken: 'real-token' }, meta)).rejects.toMatchObject({ code: 'google_unconfigured' })
    expect(accounts.loginWithGoogle).not.toHaveBeenCalled()
  })

  it('accepts a token for our app', async () => {
    tokeninfo('ilmora.apps.googleusercontent.com')
    await expect(service('ilmora.apps.googleusercontent.com').authenticateGoogle('t', { idToken: 'real-token' }, meta)).resolves.toBeTruthy()
  })
})

describe('Ж8: sign-in, registration and codes answer only the site itself', () => {
  const env = testEnv({ CORS_ORIGINS: 'https://ilmora.uz' })
  const called: string[] = []
  const auth = { authenticateGoogle: async () => { called.push('google'); return result }, requestOtp: async () => { called.push('otp'); return { ok: true } }, verifyOtp: async () => { called.push('verify'); return result } }
  const accounts = { register: async () => { called.push('register'); return result }, loginWithPassword: async () => { called.push('login'); return result } }
  const result = { accessToken: 'a', expiresInSeconds: 1, user: {}, refresh: { raw: 'r', expiresAt: new Date() } }
  const tokens = { cookieOptions: () => ({}), flagCookieOptions: () => ({}) }
  const ctl = new AuthController(auth as never, accounts as never, tokens as never, env)
  const res = { cookie: () => undefined } as never
  const ci = { ip: '1.2.3.4', userAgent: 'x' } as never
  const req = (origin?: string) => ({ headers: origin ? { origin } : {} }) as never
  const calls = (r: never, xrw: string | undefined): (() => Promise<unknown>)[] => [
    () => ctl.login(r, 't', { login: 'a', password: 'b' } as never, ci, xrw, res),
    () => ctl.register(r, 't', {} as never, ci, xrw, res),
    () => ctl.google(r, 't', {} as never, ci, xrw, res),
    () => ctl.requestOtp(r, 't', { phone: '+998901234567' } as never, ci, xrw),
    () => ctl.verifyOtp(r, 't', {} as never, ci, xrw, res),
  ]

  it('refuses a form posted from another site (no custom header) and a request from a foreign origin', async () => {
    for (const call of calls(req('https://ilmora.uz'), undefined)) await expect(Promise.resolve().then(() => call())).rejects.toMatchObject({ details: { code: 'csrf' } })
    for (const call of calls(req('https://evil.example'), 'ilmora')) await expect(Promise.resolve().then(() => call())).rejects.toMatchObject({ details: { code: 'csrf' } })
    expect(called).toEqual([])
  })

  it('lets the site itself in', async () => {
    for (const call of calls(req('https://ilmora.uz'), 'ilmora')) await call()
    expect(called).toEqual(['login', 'register', 'google', 'otp', 'verify'])
  })
})

describe('16.12 №2: the address a sign-in failure counts against', () => {
  it('keeps IPv4 as is and groups IPv6 by /64', () => {
    expect(failureAddress('203.0.113.9')).toBe('203.0.113.9')
    expect(failureAddress('::ffff:203.0.113.9')).toBe('203.0.113.9')
    expect(failureAddress(undefined)).toBe('unknown')
    expect(failureAddress('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64')
    expect(failureAddress('2001:0db8:0001:0002:ffff:0:0:2')).toBe('2001:db8:1:2::/64')
    expect(failureAddress('2001:DB8::1')).toBe('2001:db8:0:0::/64')
    expect(failureAddress('::1')).toBe('0:0:0:0::/64')
    expect(failureAddress('2001:db8:1:3::1')).not.toBe(failureAddress('2001:db8:1:2::1'))
    // IPv4-mapped IPv6 in hex or full form is the IPv4 address, not one shared bucket.
    expect(failureAddress('::ffff:cb00:7109')).toBe('203.0.113.9')
    expect(failureAddress('0:0:0:0:0:ffff:cb00:7109')).toBe('203.0.113.9')
    expect(failureAddress('::ffff:c633:6407')).toBe('198.51.100.7')
  })

  it('the sign-in limits of the throttler count IPv6 by /64 too', async () => {
    const guard = Object.create(AppThrottlerGuard.prototype) as AppThrottlerGuard
    const tracker = (req: Record<string, unknown>, ctx: ExecutionContext) => (guard as unknown as { getTracker: (r: Record<string, unknown>, c: ExecutionContext) => Promise<string> }).getTracker(req, ctx)
    const login = route(AuthController, 'login')
    expect(await tracker({ ip: '2001:db8:1:2::1', body: { login: 'aziz' } }, login)).toBe(await tracker({ ip: '2001:db8:1:2:ffff::9', body: { login: 'aziz' } }, login))
    expect(await tracker({ ip: '2001:db8:1:2::1', body: { login: 'aziz' } }, login)).toMatch(/^ip:2001:db8:1:2::\/64:login:/)
    const loginIp = throttlers(testEnv()).find((t) => t.name === 'loginIp')!
    const byNetwork = loginIp.getTracker as unknown as (r: Record<string, unknown>) => string
    expect(byNetwork({ ip: '2001:db8:1:2::1' })).toBe(byNetwork({ ip: '2001:db8:1:2:abcd::2' }))
    expect(byNetwork({ ip: '203.0.113.9' })).toBe('ip:203.0.113.9')
  })
})

describe.skipIf(!DB_AVAILABLE)('Ж7, Ж15: password sign-in lock against PostgreSQL', () => {
  const ctx = new TestContext()
  const env = testEnv({ REDIS_MODE: 'off', LOGIN_MAX_FAILURES: '3', LOGIN_LOCK_SECONDS: '60' })
  const accounts = new AccountService(ctx.prisma, ctx.tokens, ctx.audit, new RedisService(env), notificationsStub, env, new MfaService(ctx.prisma, ctx.tokens, ctx.audit, new RedisService(env), env))
  beforeAll(() => ctx.connect())
  afterAll(() => ctx.close())

  it('one phone written in different ways shares one lock (Ж7)', async () => {
    const t = await ctx.makeTenant('lock')
    const inT = <T>(fn: () => Promise<T>) => TenantContext.forTenant(t.tenantId, fn)
    const n = String(Math.floor(Math.random() * 9_000_000) + 1_000_000)
    const spellings = [`+998 93 ${n}`, `998-93-${n}`, `93${n}`, `(93) ${n.slice(0, 3)} ${n.slice(3)}`]
    for (const login of spellings.slice(0, 3)) await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'wrong wrong' }, meta))).rejects.toMatchObject({ code: 'invalid_credentials' })
    await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login: spellings[3], password: 'wrong wrong' }, meta))).rejects.toSatisfy((e) => (e as AppError).getStatus() === 429)
  })

  it('attempts sent at once cannot slip under the limit, and the login and the phone of one account share it (security review №3)', async () => {
    const t = await ctx.makeTenant('lock-race')
    const inT = <T>(fn: () => Promise<T>) => TenantContext.forTenant(t.tenantId, fn)
    const login = `race${Math.floor(Math.random() * 1e6)}`
    const opened = await inT(() => accounts.register(t.tenantId, { role: 'STUDENT', login, password: 'the right password' }, meta))
    const phone = `+99890${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
    await TenantContext.system(() => ctx.prisma.client.user.update({ where: { id: opened.user.id }, data: { phoneE164: phone } }), { tenantId: t.tenantId })
    // 20 wrong passwords at once: at most 3 are checked, the rest are refused unchecked.
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'wrong wrong' }, meta))))
    const codes = results.map((r) => ((r as PromiseRejectedResult).reason as AppError).getStatus())
    expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(3)
    expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(17)
    // Locked by the login — the phone of the same account is locked too, even with the right password.
    await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login: phone, password: 'the right password' }, meta))).rejects.toSatisfy((e) => (e as AppError).getStatus() === 429)
  })

  it('wrong passwords from another address do not lock the owner out (16.12 №2)', async () => {
    const t = await ctx.makeTenant('lock-pair')
    const inT = <T>(fn: () => Promise<T>) => TenantContext.forTenant(t.tenantId, fn)
    const login = `pair${Math.floor(Math.random() * 1e6)}`
    await inT(() => accounts.register(t.tenantId, { role: 'STUDENT', login, password: 'the right password' }, meta))
    const attacker = { ip: '203.0.113.9', userAgent: 'vitest' }
    const owner = { ip: '198.51.100.7', userAgent: 'vitest' }
    for (let i = 0; i < 3; i++) await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'wrong wrong' }, attacker))).rejects.toMatchObject({ code: 'invalid_credentials' })
    // The attacker's address is locked, even with the right password…
    await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'the right password' }, attacker))).rejects.toSatisfy((e) => (e as AppError).getStatus() === 429)
    // …the owner's is not.
    await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'the right password' }, owner))).resolves.toHaveProperty('accessToken')
    // Another address of the attacker's IPv6 /64 shares its count.
    const v6a = { ip: '2001:db8:1:2::1', userAgent: 'vitest' }
    const v6b = { ip: '2001:db8:1:2:ffff::2', userAgent: 'vitest' }
    for (let i = 0; i < 3; i++) await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'wrong wrong' }, v6a))).rejects.toMatchObject({ code: 'invalid_credentials' })
    await expect(inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'wrong wrong' }, v6b))).rejects.toSatisfy((e) => (e as AppError).getStatus() === 429)
  })

  it('wrong passwords for one account from many addresses slow it down past the ceiling, never lock the owner out (16.12 №2)', async () => {
    const slowEnv = testEnv({ REDIS_MODE: 'off', LOGIN_MAX_FAILURES: '3', LOGIN_LOCK_SECONDS: '60', LOGIN_ACCOUNT_SLOW_AFTER: '4', LOGIN_ACCOUNT_DELAY_MS: '300' })
    const slow = new AccountService(ctx.prisma, ctx.tokens, ctx.audit, new RedisService(slowEnv), notificationsStub, slowEnv, new MfaService(ctx.prisma, ctx.tokens, ctx.audit, new RedisService(slowEnv), slowEnv))
    const t = await ctx.makeTenant('lock-slow')
    const inT = <T>(fn: () => Promise<T>) => TenantContext.forTenant(t.tenantId, fn)
    const login = `slow${Math.floor(Math.random() * 1e6)}`
    const opened = await inT(() => slow.register(t.tenantId, { role: 'STUDENT', login, password: 'the right password' }, meta))
    const timed = async (ip: string, password: string) => {
      const started = Date.now()
      const outcome = await inT(() => slow.loginWithPassword(t.tenantId, { login, password }, { ip, userAgent: 'vitest' })).then(() => 'ok', (e: AppError) => e.code)
      return { outcome, ms: Date.now() - started }
    }
    // Four addresses, one wrong password each: under the per-address limit, the account reaches its ceiling.
    for (let i = 1; i <= 4; i++) expect((await timed(`203.0.113.${i}`, 'wrong wrong')).outcome).toBe('invalid_credentials')
    const events = await TenantContext.system(() => ctx.prisma.client.auditEvent.findMany({ where: { tenantId: t.tenantId, action: 'auth.login.account_slowed', entityId: opened.user.id } }), { tenantId: t.tenantId })
    expect(events).toHaveLength(1)
    // Past the ceiling: slowed, but still answered — and the owner with the right password still gets in.
    const next = await timed('203.0.113.5', 'wrong wrong')
    expect(next.outcome).toBe('invalid_credentials')
    expect(next.ms).toBeGreaterThanOrEqual(290)
    const owner = await timed('198.51.100.7', 'the right password')
    expect(owner.outcome).toBe('ok')
    expect(owner.ms).toBeGreaterThanOrEqual(290)
  })

  it('a disabled account answers the right password exactly like a wrong one (Ж15)', async () => {
    const t = await ctx.makeTenant('dis')
    const inT = <T>(fn: () => Promise<T>) => TenantContext.forTenant(t.tenantId, fn)
    const login = `off${Math.floor(Math.random() * 1e6)}`
    const opened = await inT(() => accounts.register(t.tenantId, { role: 'STUDENT', login, password: 'the right password' }, meta))
    await TenantContext.system(() => ctx.prisma.client.user.update({ where: { id: opened.user.id }, data: { isActive: false } }), { tenantId: t.tenantId })
    const right = await inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'the right password' }, meta)).catch((e: unknown) => e)
    const wrong = await inT(() => accounts.loginWithPassword(t.tenantId, { login, password: 'not the password' }, meta)).catch((e: unknown) => e)
    expect(right).toMatchObject({ code: 'invalid_credentials' })
    expect((right as AppError).getStatus()).toBe((wrong as AppError).getStatus())
  })
})
