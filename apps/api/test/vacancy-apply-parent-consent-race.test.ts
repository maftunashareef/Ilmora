import { describe, expect, it, vi } from 'vitest'
import type { RequestActor } from '../src/infra/tenancy/tenant-context'
import { StudentsService } from '../src/modules/students/students.service'
import { VacanciesService } from '../src/modules/vacancies/vacancies.service'

const Y = new Date().getUTCFullYear()
const me = { id: 'u1', roles: ['STUDENT'] } as RequestActor

/**
 * Security review of #171 (05.12): `requireReady` looked at the parent's consent outside any transaction, so a consent
 * taken back on «Мои согласия» between that look and the insert still gave a minor's application. The consent is now
 * looked at again in the insert's transaction, under the journal lock `revokeConsent` takes. Here the revocation lands
 * right after `requireReady` — the database is replaced by a recorder; vacancies.test.ts runs the rest on PostgreSQL.
 */
const build = (opts: { birthDate: string | null; parentConsentInTx: boolean; deleted?: boolean }) => {
  const calls: string[] = []
  const tx = {
    $executeRawUnsafe: vi.fn(async (_sql: string, key: string) => { calls.push(`lock ${key}`); return 1 }),
    studentProfile: {
      findFirst: vi.fn(async (args: { where: { user?: { deletedAt: null } } }) => {
        expect(args.where.user).toEqual({ deletedAt: null })
        return opts.deleted ? null : { birthDate: opts.birthDate ? new Date(`${opts.birthDate}T00:00:00Z`) : null }
      }),
    },
    studentConsent: { findFirst: vi.fn(async () => (opts.parentConsentInTx ? { id: 'pc-1' } : null)) },
    vacancyApplication: { create: vi.fn(async () => { calls.push('application'); return { id: 'app-1' } }) },
  }
  // requireReady passed: at that moment the parent's consent was in force.
  const students = Object.assign(Object.create(StudentsService.prototype) as object, {
    requireReady: vi.fn(async () => { calls.push('requireReady'); return { complete: true } }),
  })
  const prisma = {
    client: {
      vacancy: { findFirst: async () => ({ id: 'v1', title: 'Junior', companyId: 'c1' }) },
      vacancyApplication: { create: vi.fn(async () => { calls.push('application outside tx'); return { id: 'app-1' } }) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  }
  const service = Object.assign(Object.create(VacanciesService.prototype) as object, {
    prisma, students,
    contacts: { snapshotOf: async () => { calls.push('snapshot'); return {} } },
    audit: { record: vi.fn(async () => undefined) },
    notifications: { safely: async () => undefined },
    get: async () => ({ id: 'v1' }),
  }) as unknown as VacanciesService
  return { service, calls }
}

describe('Vacancy application: a parent’s consent taken back after requireReady gives no application', () => {
  it('a minor whose parent’s consent is gone by the insert: refused under the lock, nothing written', async () => {
    const { service, calls } = build({ birthDate: `${Y - 16}-05-01`, parentConsentInTx: false })
    await expect(service.apply('t1', me, 'v1', { consent: true })).rejects.toMatchObject({ code: 'parent_consent_required' })
    expect(calls).toEqual(['requireReady', 'lock consents:u1'])
  })

  it('a minor whose parent’s consent is still in force: the application is written after the lock, in the transaction', async () => {
    const { service, calls } = build({ birthDate: `${Y - 16}-05-01`, parentConsentInTx: true })
    await service.apply('t1', me, 'v1', { consent: true })
    expect(calls).toEqual(['requireReady', 'lock consents:u1', 'snapshot', 'application'])
  })

  it('of age: no parent’s consent is asked for', async () => {
    const { service, calls } = build({ birthDate: `${Y - 20}-05-01`, parentConsentInTx: false })
    await service.apply('t1', me, 'v1', { consent: true })
    expect(calls).toEqual(['requireReady', 'lock consents:u1', 'snapshot', 'application'])
  })

  it('the account deleted since requireReady: refused under the lock, no copy of its contacts written', async () => {
    const { service, calls } = build({ birthDate: `${Y - 20}-05-01`, parentConsentInTx: true, deleted: true })
    await expect(service.apply('t1', me, 'v1', { consent: true })).rejects.toMatchObject({ code: 'questionnaire_incomplete' })
    expect(calls).toEqual(['requireReady', 'lock consents:u1'])
  })

  it('a profile without a birth date: refused, not let through as «of age»', async () => {
    const { service, calls } = build({ birthDate: null, parentConsentInTx: false })
    await expect(service.apply('t1', me, 'v1', { consent: true })).rejects.toMatchObject({ code: 'questionnaire_incomplete' })
    expect(calls).toEqual(['requireReady', 'lock consents:u1'])
  })
})
