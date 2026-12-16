import { translate, type Lang, type TKey } from '@ilmora/shared'
import { isApiError, REFRESH_LIMITED } from './api'

/**
 * API error codes → dictionary keys. The API answers in English, so Uzbek and Russian screens show these texts instead
 * of the raw message. Several codes are shared by related errors (e.g. `in_use`), so each text covers all of them.
 */
export const API_ERROR_KEYS: Record<string, TKey> = {
  network_error: 'auth.err.network',
  internal_error: 'centers.form.serverError',
  not_found: 'apiError.notFound',
  forbidden: 'apiError.forbidden',
  unauthorized: 'apiError.session',
  invalid_token: 'apiError.session',
  invalid_refresh: 'apiError.session',
  unavailable: 'apiError.unavailable',
  rate_limited: 'auth.err.tooMany',
  // №19: too many refreshes of the sign-in — the session stays, try again shortly (made by the web client, not the API).
  session_refresh_limited: 'apiError.refreshLimited',
  validation_failed: 'apiError.validation',
  version_conflict: 'apiError.versionConflict',
  // sign-in and registration
  invalid_credentials: 'auth.err.invalid',
  // change of password
  no_password: 'apiError.noPassword',
  wrong_password: 'apiError.wrongPassword',
  same_password: 'apiError.samePassword',
  password_is_login: 'apiError.passwordIsLogin',
  password_change_required: 'apiError.passwordChangeRequired',
  no_login: 'apiError.noLogin',
  account_disabled: 'auth.err.disabled',
  invalid_phone: 'auth.err.phone',
  invalid_code: 'apiError.invalidCode',
  weak_password: 'auth.err.password',
  invalid_login: 'auth.err.login',
  login_taken: 'auth.err.loginTaken',
  center_managers_limit: 'mgr.err.limit',
  phone_taken: 'auth.err.phoneTaken',
  invalid_role: 'auth.err.role',
  // The API's Google sign-in is still on the server until the API team removes it; the web signs in with a login and password only.
  google_unconfigured: 'auth.err.passwordOnly',
  invalid_google_token: 'auth.err.passwordOnly',
  invalid_google_response: 'auth.err.passwordOnly',
  invalid_google_code: 'auth.err.passwordOnly',
  google_client_mismatch: 'auth.err.passwordOnly',
  missing_google_credential: 'auth.err.passwordOnly',
  incomplete_google_profile: 'auth.err.passwordOnly',
  unverified_email: 'auth.err.passwordOnly',
  consent_required: 'auth.consent.required',
  // center inquiry form
  invalid_contact_name: 'auth.err.name',
  invalid_center_name: 'apiError.centerName',
  teacher_center_required: 'apiError.teacherCenterRequired',
  subscription_closed: 'apiError.subscriptionClosed',
  // registry
  not_approved: 'apiError.notApproved',
  invalid_industry: 'apiError.invalidIndustry',
  invalid_name: 'apiError.invalidName',
  invalid_region: 'apiError.invalidRegion',
  invalid_district: 'apiError.invalidDistrict',
  invalid_job_title: 'apiError.invalidJobTitle',
  already_has_institution: 'apiError.alreadyHasInstitution',
  already_claimed: 'apiError.alreadyClaimed',
  institution_details_required: 'apiError.institutionDetailsRequired',
  under_review: 'apiError.underReview',
  stir_taken: 'apiError.stirTaken',
  invalid_direction: 'apiError.invalidDirection',
  direction_listed_twice: 'apiError.directionListedTwice',
  already_submitted: 'apiError.alreadySubmitted',
  already_approved: 'apiError.alreadyApproved',
  incomplete_profile: 'apiError.incompleteProfile',
  not_pending: 'apiError.notPending',
  // second factor (ministry and Super Admins)
  mfa_unavailable: 'apiError.mfaUnavailable',
  mfa_password_login: 'apiError.mfaPasswordLogin',
  invalid_challenge: 'apiError.invalidChallenge',
  mfa_already_enabled: 'apiError.mfaAlreadyEnabled',
  mfa_setup_first: 'apiError.mfaSetupFirst',
  // company profile
  already_has_company: 'apiError.alreadyHasCompany',
  company_registered: 'apiError.companyRegistered',
  file_not_uploaded: 'apiError.fileNotUploaded',
  invalid_file: 'apiError.invalidFile',
  // training requests
  request_closed: 'apiError.requestClosed',
  offer_decided: 'apiError.offerDecided',
  offer_exists: 'apiError.offerExists',
  questionnaire_incomplete: 'apiError.questionnaireIncomplete',
  // «Мои согласия»: why a consent cannot be given (the codes are `ConsentGiveBlock`, @ilmora/shared)
  questionnaire_required: 'st.c.block.questionnaire_required',
  parent_consent_required: 'st.c.block.parent_consent_required',
  guardian_details_required: 'st.c.block.guardian_details_required',
  consent_studying_only: 'st.c.block.consent_studying_only',
  parent_consent_adult: 'st.c.block.parent_consent_adult',
  certificates_limit: 'apiError.certificatesLimit',
  certificate_exists: 'apiError.certificateExists',
  // graduation announcements and contact requests
  contact_request_exists: 'apiError.contactRequestExists',
  contact_request_decided: 'apiError.contactRequestDecided',
  contact_not_open: 'apiError.contactNotOpen',
  announcement_closed: 'apiError.announcementClosed',
  announcement_not_draft: 'apiError.announcementNotDraft',
  announcement_not_published: 'apiError.announcementNotPublished',
  invalid_line: 'apiError.invalidLine',
  response_exists: 'apiError.responseExists',
  response_decided: 'apiError.responseDecided',
  // help with the contract fee
  contract_help_exists: 'apiError.contractHelpExists',
  contract_help_profile: 'apiError.contractHelpProfile',
  // practice and internships
  vacancy_closed: 'apiError.vacancyClosed',
  application_exists: 'apiError.applicationExists',
  application_decided: 'apiError.applicationDecided',
  // Super Admin: reference data
  industry_exists: 'apiError.industryExists',
  stir_locked: 'apiError.stirLocked',
  already_blocked: 'apiError.alreadyBlocked',
  not_blocked: 'apiError.notBlocked',
  not_claimed: 'apiError.notClaimed',
  direction_exists: 'apiError.directionExists',
  invalid_merge: 'apiError.invalidMerge',
  // cart and subscription
  renewal_too_early: 'apiError.renewalTooEarly',
  renewal_unavailable: 'apiError.renewalUnavailable',
  offer_required: 'apiError.offerRequired',
  payment_unavailable: 'apiError.paymentUnavailable',
  review_changed: 'apiError.reviewChanged',
  study_changed: 'apiError.studyChanged',
  no_recipients: 'apiError.noRecipients',
  phone_not_linked: 'forgot.noAccount',
  no_password_to_reset: 'forgot.smsOnlyAccount',
  sms_unavailable: 'forgot.smsUnavailable',
  password_reset_by_admin: 'apiError.passwordResetByAdmin',
  refund_courses: 'apiError.refundCourses',
  refund_whole_package: 'apiError.refundWholePackage',
  refund_open: 'apiError.refundOpen',
  refund_state: 'apiError.refundState',
  refund_amount: 'apiError.refundAmount',
  refund_courses_removed: 'apiError.refundCoursesRemoved',
  refund_above_requested: 'apiError.refundAboveRequested',
  name_locked: 'apiError.nameLocked',
  center_code_invalid: 'attend.center.invalid',
  center_live_code_off: 'apiError.centerLiveCodeOff',
  refund_reason_text: 'apiError.refundReasonText',
  full: 'capacity.full',
  duplicate: 'builder.duplicate',
  'no-package': 'builder.pickPackageFirst',
  incomplete: 'apiError.incomplete',
  limit: 'apiError.limit',
  disabled: 'apiError.disabled',
  subscription_exists: 'apiError.subscriptionExists',
  payment_not_pending: 'apiError.paymentNotPending',
  // course and catalog management
  online_fields_on_offline_course: 'apiError.onlineFields',
  online_course_no_discount: 'apiError.onlineNoDiscount',
  online_course_is_free: 'apiError.onlineFree',
  online_course_has_no_groups: 'apiError.onlineNoGroups',
  external_url_required: 'admin.course.linkInvalid',
  provider_required: 'admin.course.linkInvalid',
  has_groups: 'admin.course.formatLocked',
  has_enrollments: 'apiError.hasEnrollments',
  in_use: 'admin.centers.inUse',
  center_required: 'apiError.centerRequired',
  center_teacher_required: 'apiError.centerRequired',
  teacher_required: 'apiError.teacherRequired',
  invalid_schedule: 'apiError.schedule',
  invalid_featured: 'apiError.featured',
  storage_not_configured: 'studio.channel.storageUnavailable',
  storage_unavailable: 'studio.upload.unavailable',
  invalid_site_config: 'apiError.siteConfig',
  // university packages
  invalid_preset_course: 'apiError.presetData',
  unknown_university: 'apiError.presetData',
  duplicate_university: 'apiError.duplicateUniversity',
  unknown_direction: 'apiError.unknownDirection',
  duplicate_direction: 'apiError.duplicateDirection',
  preset_not_ready: 'admin.uni.publishBlocked',
  preset_not_verified: 'admin.uni.publishBlocked',
  published_preset_removed: 'admin.uni.deletePublished',
  // attendance
  session_cancelled: 'apiError.sessionCancelled',
  attendance_closed: 'apiError.attendanceClosed',
  attendance_expired: 'attend.expired',
  not_enrolled: 'apiError.notEnrolled',
  session_exists: 'session.exists',
  has_attendance: 'session.hasAttendance',
  invalid_date: 'apiError.schedule',
  // educational centers
  center_not_approved: 'center.err.notApproved',
  center_blocked: 'center.blockedNotice',
  wrong_center: 'center.err.wrongCenter',
  teacher_not_in_center: 'center.err.teacherNotInCenter',
  teacher_login_not_found: 'center.err.teacherNotFound',
  teacher_elsewhere: 'center.err.teacherElsewhere',
  no_pending_name: 'apiError.versionConflict',
  invalid_course: 'apiError.validation',
  wrong_course: 'apiError.forbidden',
  // Super Admin
  owner_protected: 'admin.accounts.ownerProtected',
  self_roles: 'admin.accounts.selfRoles',
  owner_server_only: 'admin.accounts.ownerServerOnly',
  privileged_center_role: 'admin.accounts.privilegedCenterRole',
  no_roles: 'admin.accounts.noRoles',
  center_admin_needs_center: 'admin.accounts.centerRequired',
  center_not_found: 'admin.accounts.centerNotFound',
  self_delete: 'apiError.forbidden',
  lesson_count_required: 'admin.packages.lessonCount',
  // the center's students table, invitations, journal, homework (ТЗ 2026-11-18)
  student_invalid: 'apiError.validation',
  student_phone_taken: 'cs.err.phoneTaken',
  ilmora_record_readonly: 'cs.form.ilmoraNote',
  invite_not_needed: 'cs.form.ilmoraNote',
  invite_accepted: 'cs.invite.alreadyAccepted',
  invite_limit: 'cs.err.inviteLimit',
  invite_no_phone: 'cs.err.inviteNoPhone',
  invite_invalid: 'invite.invalid',
  invite_already_member: 'invite.already',
  import_bad_file: 'cs.import.badFile',
  import_too_many_rows: 'cs.err.tooManyRows',
  import_has_errors: 'cs.err.importHasErrors',
  session_not_yet: 'journal.notYet',
  journal_mark_conflict: 'journal.err.markConflict',
  student_left: 'journal.err.studentLeft',
  qr_read_only: 'journal.err.qrReadOnly',
  // the price calculator (ТЗ 2026-11-18, 9)
  course_price_invalid: 'calc.err.price',
  student_discount_required: 'calc.err.discountRequired',
  discount_over_limit: 'calc.err.overLimit',
  free_course_no_discount: 'calc.err.freeNoDiscount',
  homework_bad_link: 'hw.badLink',
  // a material's link that does not fit the saved material (security review 16.12 №1)
  resource_bad_url: 'hw.badLink',
  homework_zip_not_yet: 'hw.err.zip',
  homework_due_past: 'hw.err.duePast',
  homework_has_submissions: 'hw.err.hasSubmissions',
  homework_not_in_group: 'hw.err.notInGroup',
  homework_nothing_to_grade: 'hw.err.nothingToGrade',
  homework_closed: 'hw.err.closed',
  homework_submissions_limit: 'hw.err.submissionsLimit',
  homework_mode: 'hw.err.mode',
  homework_empty: 'hw.needOne',
}

/**
 * Minutes to wait after a 429. The API puts `details.retryAfterSeconds` (also the Retry-After header) on every 429: the
 * error's own term or the rate limiter's, 60 only when neither is known. Null when the answer carries no term.
 */
export function retryMinutes(err: unknown): number | null {
  if (!isApiError(err) || err.status !== 429) return null
  const s = (err.details as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds
  return typeof s === 'number' && Number.isFinite(s) && s > 0 ? Math.max(1, Math.ceil(s / 60)) : null
}

/** A wait up to this many minutes is said in minutes; a longer one (the daily limits) in hours, rounded up. */
const RETRY_MINUTES_MAX = 90

/**
 * «Слишком много попыток. Повторите через N мин.» — «через N ч.» when the wait is over RETRY_MINUTES_MAX minutes
 * (a daily limit would read «через 1380 мин.») — or «Попробуйте позже» when the API gave no term.
 */
export function tooManyText(err: unknown, lang: Lang): string {
  const m = retryMinutes(err)
  if (!m) return translate(lang, 'auth.err.tooMany')
  return m > RETRY_MINUTES_MAX ? translate(lang, 'apiError.retryInHours', { n: Math.ceil(m / 60) }) : translate(lang, 'apiError.retryIn', { n: m })
}

/**
 * The text to show for a failed request. English keeps the API's own (more specific) message; Uzbek and Russian get the
 * translated text for the error code, or a generic one, so no English sentence appears on those screens.
 */
export function apiErrorText(err: unknown, lang: Lang): string {
  // A 429 says how long to wait, in every language (the sign-in refresh has its own text: REFRESH_LIMITED).
  if (isApiError(err) && err.status === 429 && err.code !== REFRESH_LIMITED) return tooManyText(err, lang)
  if (!isApiError(err)) {
    if (lang === 'en' && err instanceof Error && err.message) return err.message
    return translate(lang, 'apiError.generic')
  }
  // `conflict` is both a duplicate record (409) and two overlapping groups in a selection (422).
  const key = err.code === 'conflict' ? (err.status === 409 ? 'apiError.duplicateRecord' : 'builder.conflictHint') : API_ERROR_KEYS[err.code]
  // The client's own network error message is Uzbek, so it is translated in every language.
  if (lang === 'en' && err.message && err.code !== 'network_error') return err.message
  return translate(lang, key ?? 'apiError.generic')
}
