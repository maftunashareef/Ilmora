import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { registrySearchKey } from '@ilmora/shared'
import { JOBS } from '../src/infra/queue/queues'
import { TenantContext } from '../src/infra/tenancy/tenant-context'
import { purgeStudentCardViews, STUDENT_CARD_VIEWS_KEEP_MS, STUDENT_CARDS_WINDOW_MS } from '../src/modules/graduates/company-students.service'
import { OutboxProcessor } from '../src/modules/payments/outbox.processor'
import { DB_AVAILABLE, TestContext } from './helpers'

const HOUR = 3_600_000

/**
 * Review 13.11: CompanyStudentCardView (the counter of the daily limit of student cards, С-1) only grew — a row per page
 * ever shown to a company, though the limit reads the last 24 hours. The maintenance worker now deletes the rows that
 * left the window (with an hour of margin for clocks), on a repeatable schedule like the other purges.
 */
describe('CompanyStudentCardView: rows outside the window of the limit are purged', () => {
  it('keeps the window of the limit itself and an hour more', () => {
    expect(STUDENT_CARDS_WINDOW_MS).toBe(24 * HOUR)
    expect(STUDENT_CARD_VIEWS_KEEP_MS).toBe(25 * HOUR)
  })

  it('the worker schedules the purge and runs it', async () => {
    const schedulers: { id: string; every?: number; name: string }[] = []
    const queue = { upsertJobScheduler: vi.fn(async (id: string, repeat: { every?: number }, tpl: { name: string }) => { schedulers.push({ id, every: repeat.every, name: tpl.name }) }) }
    const deleteMany = vi.fn(async (_args: unknown) => ({ count: 3 }))
    const prisma = { client: { companyStudentCardView: { deleteMany } } }
    const processor = Object.assign(Object.create(OutboxProcessor.prototype), { queue, prisma, env: { SCHEDULE_TIMEZONE: 'Asia/Tashkent' } }) as OutboxProcessor

    await processor.onModuleInit()
    expect(schedulers).toContainEqual({ id: 'student-card-views-purge', every: 6 * HOUR, name: JOBS.maintenance.purgeStudentCardViews })

    const before = Date.now()
    expect(await processor.process({ name: JOBS.maintenance.purgeStudentCardViews } as never)).toEqual({ removed: 3 })
    const where = (deleteMany.mock.calls[0][0] as { where: { createdAt: { lt: Date } } }).where
    expect(Object.keys(where)).toEqual(['createdAt'])
    expect(where.createdAt.lt.getTime()).toBeGreaterThanOrEqual(before - STUDENT_CARD_VIEWS_KEEP_MS)
    expect(where.createdAt.lt.getTime()).toBeLessThanOrEqual(Date.now() - STUDENT_CARD_VIEWS_KEEP_MS)
  })
})

describe.skipIf(!DB_AVAILABLE)('CompanyStudentCardView purge, in the database', () => {
  const ctx = new TestContext()
  beforeAll(() => ctx.connect())
  afterAll(() => ctx.close())

  it('deletes only rows older than the window and its margin, for every company; the count of the limit is unchanged', async () => {
    const t = await ctx.makeTenant('scv-purge')
    const db = ctx.prisma.client
    const company = (name: string, stir: string) => TenantContext.forTenant(t.tenantId, () => db.company.create({ data: { tenantId: t.tenantId, stir, name, searchKey: registrySearchKey(name), status: 'APPROVED', approvedAt: new Date() } }))
    const a = await company('Purge A', '405555551')
    const b = await company('Purge B', '405555552')
    const now = Date.now()
    const row = (companyId: string, hoursAgo: number, cards = 1) => db.companyStudentCardView.create({ data: { companyId, cards, createdAt: new Date(now - hoursAgo * HOUR) } })
    await row(a.id, 1, 5)
    await row(a.id, 23, 7)
    await row(a.id, 24.5, 2) // out of the limit, still inside the margin: kept
    await row(a.id, 26)
    await row(a.id, 24 * 30)
    await row(b.id, 48)
    await row(b.id, 2, 4)
    const counted = async (companyId: string) => (await db.companyStudentCardView.aggregate({ where: { companyId, createdAt: { gt: new Date(Date.now() - STUDENT_CARDS_WINDOW_MS) } }, _sum: { cards: true } }))._sum.cards ?? 0
    const [beforeA, beforeB] = [await counted(a.id), await counted(b.id)]

    // Other files' old rows go too (the test database is shared): at least this file's three.
    expect(await purgeStudentCardViews(ctx.prisma, new Date(now))).toBeGreaterThanOrEqual(3)
    const left = await db.companyStudentCardView.findMany({ where: { companyId: { in: [a.id, b.id] } }, select: { companyId: true, cards: true } })
    expect(left.filter((r) => r.companyId === a.id).map((r) => r.cards).sort()).toEqual([2, 5, 7])
    expect(left.filter((r) => r.companyId === b.id).map((r) => r.cards)).toEqual([4])
    expect([await counted(a.id), await counted(b.id)]).toEqual([beforeA, beforeB])
    // Run again: nothing more to delete.
    expect(await purgeStudentCardViews(ctx.prisma, new Date(now))).toBe(0)
  })
})
