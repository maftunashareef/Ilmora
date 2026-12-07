import { describe, expect, it } from 'vitest'
import { EMPTY_QUESTIONNAIRE, type StudentQuestionnaire } from '@ilmora/shared'
import type { RequestActor } from '../src/infra/tenancy/tenant-context'
import { type QuestionnaireState, StudentsService } from '../src/modules/students/students.service'

const Y = new Date().getUTCFullYear()
const me = { id: 'u1', roles: ['STUDENT'] } as RequestActor

/** A full questionnaire of a minor with the parent's details; `guardianConsent` mirrors the consent in force. */
const minor = (over: Partial<StudentQuestionnaire> = {}): StudentQuestionnaire => ({
  ...EMPTY_QUESTIONNAIRE, status: 'STUDYING', institutionType: 'TECHNIKUM', institution: { id: 'i1', name: 'Toşkent IT texnikumi', region: 'tashkent-city' },
  course: 2, direction: { id: 'd1', name: 'Dasturlaş' }, studyForm: 'CONTRACT', contractSum: 5_000_000, graduationYear: Y + 1,
  fullName: 'Aziz Karimov', birthDate: `${Y - 16}-05-01`, region: 'tashkent-city', district: 'Çilonzor', phone: '+998 93 555 44 33', email: 'aziz@mail.uz',
  about: 'Python', guardianName: 'Karimova Malika', guardianPhone: '901234568', guardianConsent: true, consents: {}, ...over,
})

/** The service with the questionnaire as it reads from the database replaced by `q` (complete — as the real one computes it). */
const service = (q: StudentQuestionnaire | null) => {
  const s = Object.create(StudentsService.prototype) as StudentsService
  const missing = (s as unknown as { missing(q: StudentQuestionnaire): unknown[] }).missing.bind(s)
  const state: QuestionnaireState = { questionnaire: q, complete: !!q && missing(q).length === 0, studyConfirmed: null, parentConsentOnRecord: true }
  return Object.assign(s, { questionnaire: async () => state })
}

/**
 * Review 13.11: applying to a vacancy and asking for help with the contract told a minor whose parent's consent was not in
 * force «fill in the questionnaire to the end» — the questionnaire was full; the parent's consent was the reason. The
 * refusal stays a refusal; only its code changes, to the one «Мои согласия» use for the same rule.
 */
describe('Applications and contract help: a minor without the parent’s consent is told so', () => {
  it('a full questionnaire with the parent’s consent in force passes', async () => {
    await expect(service(minor()).requireReady(me)).resolves.toMatchObject({ complete: true })
  })

  it('a full questionnaire without the parent’s consent in force → parent_consent_required (422), not questionnaire_incomplete', async () => {
    await expect(service(minor({ guardianConsent: false })).requireReady(me)).rejects.toMatchObject({ code: 'parent_consent_required', status: 422 })
  })

  it('anything else missing is still «fill in the questionnaire», with or without the parent’s consent', async () => {
    await expect(service(null).requireReady(me)).rejects.toMatchObject({ code: 'questionnaire_incomplete', status: 422 })
    await expect(service(minor({ guardianConsent: false, guardianName: '' })).requireReady(me)).rejects.toMatchObject({ code: 'questionnaire_incomplete' })
    await expect(service(minor({ about: '', fullName: '' })).requireReady(me)).rejects.toMatchObject({ code: 'questionnaire_incomplete' })
  })
})
