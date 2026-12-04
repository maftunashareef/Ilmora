import { describe, expect, it, vi } from 'vitest'
import type { RequestActor } from '../src/infra/tenancy/tenant-context'
import { ContractHelpService } from '../src/modules/contract-help/contract-help.service'
import { StudentsService } from '../src/modules/students/students.service'

const Y = new Date().getUTCFullYear()
const me = { id: 'u1', roles: ['STUDENT'] } as RequestActor
const INPUT = { motivation: 'Oilada imkon yöq, IT sohasida işlamoqçiman.', yearsToWork: 3, workRegion: 'ANY' as const, consent: true as const }
const IT = { id: 'ind-it', slug: 'it', name: { uz: 'IT' } }
const DIRECTION = { id: 'd1', name: 'Dasturlaş', origin: 'IMPORT', code: null, industry: IT, mergedInto: null }

/**
 * Review 13.11: the tick of the contract-help form wrote the CONTRACT_HELP_CARD consent straight into the journal — no
 * `student.consent.give` audit row, and without the rule of «Мои согласия». It now goes through the one routine every
 * consent is given by (StudentsService.giveConsentIn): the lock, `consentGiveBlock`, the row and its audit row, all in the
 * transaction that creates the request. The database itself is replaced by a recorder here; contract-help.test.ts runs
 * the same against PostgreSQL.
 */
const build = (opts: { inForce?: boolean; birthDate?: string; parentConsent?: boolean } = {}) => {
  const calls: string[] = []
  const tx = {
    $executeRawUnsafe: vi.fn(async (_sql: string, key: string) => { calls.push(`lock ${key}`); return 1 }),
    studentProfile: { findFirst: vi.fn(async () => ({ mode: 'STUDYING', birthDate: new Date(`${opts.birthDate ?? `${Y - 20}-05-01`}T00:00:00Z`), parentName: 'Karimova Malika', parentPhone: '+998901234568' })) },
    studentConsent: {
      findFirst: vi.fn(async () => (opts.inForce ? { id: 'consent-0' } : null)),
      findMany: vi.fn(async () => [...(opts.inForce ? [{ kind: 'CONTRACT_HELP_CARD' }] : []), ...(opts.parentConsent ? [{ kind: 'PARENT_CONSENT' }] : [])]),
      create: vi.fn(async (args: { data: { kind: string; ip: string | null } }) => { calls.push(`consent ${args.data.kind} ${args.data.ip}`); return { id: 'consent-1' } }),
    },
    contractHelpRequest: { create: vi.fn(async () => { calls.push('request'); return { id: 'req-1' } }) },
  }
  const studentAudit = { record: vi.fn(async (input: { tx?: unknown; action: string }) => { calls.push(`audit ${input.action}${input.tx === tx ? ' (in tx)' : ''}`) }) }
  const students = Object.assign(Object.create(StudentsService.prototype) as object, {
    audit: studentAudit,
    questionnaire: async () => ({ questionnaire: null, complete: true, studyConfirmed: null, parentConsentOnRecord: true }),
  })
  const prisma = {
    client: {
      studentProfile: { findFirstOrThrow: async () => ({ institutionId: 'i1', regionId: 'r1', studyForm: 'CONTRACT', contractAmountMinor: 500_000_000n, direction: DIRECTION }) },
      $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  }
  const service = Object.assign(Object.create(ContractHelpService.prototype) as object, {
    prisma, students,
    audit: { record: vi.fn(async () => undefined) },
    notifications: { safely: async () => undefined },
    ownDto: async () => ({ id: 'req-1' }),
  }) as unknown as ContractHelpService
  return { service, calls, tx, studentAudit }
}

describe('Contract-help form: consent 2 is given like every consent — audited in the same transaction', () => {
  it('a new consent row comes with its student.consent.give audit row, in the request’s transaction, under the journal lock', async () => {
    const { service, calls, studentAudit } = build()
    await service.create('t1', me, INPUT, '10.0.0.2')
    expect(calls).toEqual(['lock consents:u1', 'consent CONTRACT_HELP_CARD 10.0.0.2', 'audit student.consent.give (in tx)', 'request'])
    expect(studentAudit.record).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 't1', action: 'student.consent.give', entityType: 'StudentConsent', entityId: 'consent-1',
      after: expect.objectContaining({ kind: 'CONTRACT_HELP_CARD', userId: 'u1' }), reason: 'contract_help_form',
    }))
  })

  it('a consent in force already: no second row, no audit row', async () => {
    const { service, calls, tx, studentAudit } = build({ inForce: true })
    await service.create('t1', me, INPUT)
    expect(calls).toEqual(['lock consents:u1', 'request'])
    expect(tx.studentConsent.create).not.toHaveBeenCalled()
    expect(studentAudit.record).not.toHaveBeenCalled()
  })

  it('the rule of «Мои согласия» applies under the lock: a minor whose parent’s consent is gone gets nothing written', async () => {
    const { service, calls } = build({ birthDate: `${Y - 16}-05-01`, parentConsent: false })
    await expect(service.create('t1', me, INPUT)).rejects.toMatchObject({ code: 'parent_consent_required' })
    expect(calls).toEqual(['lock consents:u1'])
  })
})
