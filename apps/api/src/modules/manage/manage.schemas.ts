import { checkDiscount, COMMISSION_MAX_PERCENT, COMMISSION_MIN_PERCENT, isSafeExternalUrl, MAX_DISCOUNT_PERCENT, MIN_DISCOUNT_PERCENT, REGISTRY_INSTITUTION_TYPES } from '@ilmora/shared'
import { z } from 'zod'

export const L = z.object({ uz: z.string().max(2000), ru: z.string().max(2000), en: z.string().max(2000) }).strict()
const id = z.string().min(1).max(80)
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const status = z.enum(['draft', 'published', 'archived'])
const visibility = z.enum(['public', 'private'])

/**
 * Links and media addresses a teacher or a center saves and the site renders (security check 19.11 №3, 16.12 №1).
 * - a link (material, video link): a plain https link to a named host (`isSafeExternalUrl`);
 * - a media address (cover, thumbnail, avatar, banner, uploaded video): that, a key of our storage
 *   (`<prefix>/...`), or a path on this site (`/images/...`, `/<key>` when storage has no public base).
 * Never `javascript:`, `data:`, `http:`, `//host`, `/\\host`, IP hosts or `..` in a key. '' is kept as "no value".
 */
const STORAGE_PREFIXES = ['avatars', 'banners', 'courses', 'thumbnails', 'videos', 'resources', 'universities']
/** Segments of letters, digits, `_`, `-` and `.` that never start with a dot, so `.` and `..` are impossible. */
const SAFE_SEGMENTS = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/
const isStorageKey = (v: string) => v.includes('/') && SAFE_SEGMENTS.test(v) && STORAGE_PREFIXES.includes(v.split('/')[0])
const isSitePath = (v: string) => v.startsWith('/') && SAFE_SEGMENTS.test(v.slice(1))
export const isSafeMediaUrl = (v: string) => v === '' || isSafeExternalUrl(v) || isStorageKey(v) || isSitePath(v)
export const SafeMediaUrl = z.string().trim().max(500).refine(isSafeMediaUrl, { message: 'Must be a plain https link, a path on this site or a storage key' })
const SafeLink = z.string().trim().max(500).refine((v) => v === '' || isSafeExternalUrl(v), 'Must be a plain https link')

export const PublishableInput = z.object({
  status: status.optional(),
  visibility: visibility.optional(),
  audience: z.object({ studentIds: z.array(id).max(500), groupIds: z.array(id).max(100) }).strict().optional(),
  featured: z.boolean().optional(),
  reviewRequested: z.boolean().optional(),
}).strict()
export type PublishableInput = z.infer<typeof PublishableInput>

const GroupBase = z.object({
  name: z.string().min(1).max(80),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  start: hhmm,
  end: hhmm,
  room: z.string().max(40).default(''),
  capacity: z.number().int().min(1).max(500),
}).strict()
export const GroupInput = GroupBase.refine((g) => g.start < g.end, { message: 'start must be before end', path: ['end'] })
export const GroupPatch = GroupBase.partial().refine((g) => !g.start || !g.end || g.start < g.end, { message: 'start must be before end', path: ['end'] })
export type GroupInput = z.infer<typeof GroupInput>

/**
 * A course discount window (instants as UTC ISO strings): the student discount S of ТЗ 18.11, 9.1 — at least 5%; the upper
 * limit depends on the course and is checked by ManageService (`discount_over_limit`): 50% on a course of the calculator
 * (equal halves, 23.11), 100% − K on a course from before it.
 */
export const DiscountInput = z
  // endsAt null: a permanent discount; a date: a time-limited one — the center chooses (22.11).
  .object({ percent: z.number().int().min(MIN_DISCOUNT_PERCENT).max(MAX_DISCOUNT_PERCENT), startsAt: z.string().datetime(), endsAt: z.string().datetime().nullable() })
  .strict()
  .refine((d) => checkDiscount(d, MAX_DISCOUNT_PERCENT).ok, { message: 'The discount must end after it starts' })

/** Super Admin: ILMORA's commission K, % of a course's price, one for every center (ТЗ 18.11, 9.5). */
export const CommissionInput = z.object({ commissionPercent: z.number().int().min(COMMISSION_MIN_PERCENT).max(COMMISSION_MAX_PERCENT) }).strict()
export type CommissionInput = z.infer<typeof CommissionInput>

/** Body of PUT manage/courses/:id/discount: the new window, or null to remove the discount. */
export const CourseDiscountBody = z.object({ discount: DiscountInput.nullable() }).strict()

/** Learning format of a course; the service applies the rules for each (see ManageService.createCourse). */
export const LearningFormatInput = z.enum(['OFFLINE', 'ONLINE'])
export const CertificateInput = z.enum(['NONE', 'FREE', 'PAID', 'AVAILABLE'])

export const CourseInput = z.object({
  title: L,
  categoryId: id,
  /** OFFLINE courses need a center and a teacher; ONLINE courses belong to the platform center and ignore them. */
  centerId: id.optional(),
  teacherId: id.optional(),
  subjectId: id.nullable().optional(),
  learningFormat: LearningFormatInput.optional(),
  /** ONLINE only: the course page on the provider's site (plain https). */
  externalUrl: z.string().max(500).refine(isSafeExternalUrl, 'externalUrl must be a plain https link').nullable().optional(),
  providerName: z.string().trim().min(1).max(120).nullable().optional(),
  instructorName: z.string().trim().max(160).nullable().optional(),
  certificate: CertificateInput.optional(),
  durationText: L.nullable().optional(),
  summary: L,
  description: L,
  curriculum: z.array(L).max(40),
  level: z.enum(['beginner', 'intermediate', 'advanced']),
  durationMonths: z.number().int().min(1).max(36),
  /** Monthly price in so'm (converted to tiyin server-side). */
  price: z.number().int().min(0).max(100_000_000),
  coverSeed: z.number().int().min(0).max(10_000).optional(),
  imageUrl: SafeMediaUrl.nullable().optional(),
  meyosGrant: z.boolean().optional(),
  /** A discount window; null removes it, leaving it out keeps the current one. Only the Super Admin or the course's center may set it. */
  discount: DiscountInput.nullable().optional(),
}).strict().merge(PublishableInput)
export const CoursePatch = CourseInput.partial()

export const VideoInput = z.object({
  teacherId: id.optional(),
  courseId: id.nullable().optional(),
  title: L,
  description: L,
  source: z.union([z.object({ kind: z.literal('link'), url: SafeLink.refine((v) => v !== '', 'A video link is required') }).strict(), z.object({ kind: z.literal('upload'), key: z.string().max(300), url: SafeMediaUrl.optional() }).strict()]),
  durationSec: z.number().int().min(0).max(86_400).default(0),
  thumbnailUrl: SafeMediaUrl.nullable().optional(),
  coverSeed: z.number().int().min(0).max(10_000).optional(),
}).strict().merge(PublishableInput)
export const VideoPatch = VideoInput.partial()

export const PlaylistInput = z.object({
  teacherId: id.optional(),
  title: L,
  description: L,
  videoIds: z.array(id).max(200),
  coverSeed: z.number().int().min(0).max(10_000).optional(),
}).strict().merge(PublishableInput)
export const PlaylistPatch = PlaylistInput.partial()

const ResourceBase = z.object({
  teacherId: id.optional(),
  courseId: id.nullable().optional(),
  title: L,
  description: L,
  kind: z.enum(['pdf', 'doc', 'sheet', 'link', 'other']),
  file: z.object({ name: z.string().max(200), size: z.number().int().min(0), mime: z.string().max(100), key: z.string().max(300).optional() }).strict().nullable().optional(),
  /** With `file`: the uploaded file's storage address (media rule); without it: the material link (https only). */
  url: z.string().trim().max(500).nullable().optional(),
  pages: z.number().int().min(0).max(10_000).nullable().optional(),
}).strict().merge(PublishableInput)
/** A material's `url`: the uploaded file's storage address when it has a file, otherwise an https link. */
export const resourceUrlOk = (url: string | null | undefined, hasFile: boolean) => url == null || url === '' || (hasFile ? isSafeMediaUrl(url) : isSafeExternalUrl(url))
/**
 * `url` is checked against `file` of the same body. A PATCH without `file` cannot tell yet: it passes the wider media
 * rule here and ManageService.updateResource checks it against the saved material.
 */
const checkResourceUrl = (r: { file?: unknown; url?: string | null }, ctx: z.RefinementCtx) => {
  const ok = r.file === undefined && !('file' in r) ? r.url == null || isSafeMediaUrl(r.url) : resourceUrlOk(r.url, !!r.file)
  if (!ok) ctx.addIssue({ code: 'custom', path: ['url'], message: r.file ? 'A file address must be our storage or a plain https link' : 'Must be a plain https link' })
}
export const ResourceInput = ResourceBase.superRefine((r, ctx) => checkResourceUrl({ ...r, file: r.file ?? null }, ctx))
export const ResourcePatch = ResourceBase.partial().superRefine(checkResourceUrl)

export const SubjectInput = z.object({ teacherId: id.optional(), name: L, description: L }).strict()
/** What a center is (`Center.kind`): a learning center, a university, a college, a technikum, a lyceum or a school. */
export const CenterKind = z.enum(REGISTRY_INSTITUTION_TYPES)
export const CenterInput = z.object({ name: z.string().min(1).max(120), kind: CenterKind.optional(), district: L, description: L, tone: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), address: z.string().max(300).nullable().optional() }).strict()
/** Super Admin: approval state of a center. */
export const CenterStatusInput = z.object({ status: z.enum(['PENDING', 'ACTIVE', 'BLOCKED', 'REJECTED']), reason: z.string().trim().max(300).optional() }).strict()
export type CenterStatusInput = z.infer<typeof CenterStatusInput>
/** Super Admin: apply (true) or discard (false) the new name a center asked for. */
export const CenterNameReviewInput = z.object({ approve: z.boolean() }).strict()
export const DeleteUserInput = z.object({ reason: z.string().trim().min(3).max(300) }).strict()
/** Center workspace: the center's own profile and check-in settings (all optional; only sent fields change). */
export const CenterProfileInput = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  /** What the center is; it says so itself, the Super Admin can correct it (audited). */
  kind: CenterKind.optional(),
  district: L.optional(),
  description: L.optional(),
  tone: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().min(7).max(20).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  /** Metres; null switches the location check off. */
  geoRadiusM: z.number().int().min(20).max(5000).nullable().optional(),
  checkInBeforeMin: z.number().int().min(0).max(180).optional(),
  absenceAfterMin: z.number().int().min(0).max(240).optional(),
}).strict()
export type CenterProfileInput = z.infer<typeof CenterProfileInput>
/** Center workspace: a teacher of the center; `login` links the registered account of that teacher. */
export const CenterTeacherInput = z.object({
  name: z.string().trim().min(1).max(120),
  title: L.optional(),
  bio: L.optional(),
  tagline: L.optional(),
  expertise: z.array(z.string().max(60)).max(20).optional(),
  avatarUrl: SafeMediaUrl.nullable().optional(),
  login: z.string().trim().min(3).max(32).optional(),
}).strict()
export const CenterTeacherPatch = CenterTeacherInput.omit({ login: true }).partial()
export type CenterTeacherInput = z.infer<typeof CenterTeacherInput>
export type CenterTeacherPatch = z.infer<typeof CenterTeacherPatch>
export const CategoryInput = z.object({ name: L, glyph: z.string().max(8).optional(), sortOrder: z.number().int().optional() }).strict()

export const TeacherInput = z.object({
  name: z.string().min(1).max(120),
  title: L,
  bio: L,
  expertise: z.array(z.string().max(60)).max(20),
  centerId: id,
  avatarSeed: z.number().int().optional(),
  bannerTone: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  avatarUrl: SafeMediaUrl.nullable().optional(),
  bannerUrl: SafeMediaUrl.nullable().optional(),
  tagline: L,
  channelActive: z.boolean().optional(),
  featured: z.object({ type: z.enum(['course', 'playlist']), id }).strict().nullable().optional(),
  /** Phone of the login account to link (creates the user if missing). */
  phone: z.string().min(7).max(20).optional(),
}).strict()
export const TeacherPatch = TeacherInput.partial()
export const AvatarUploadUrlInput = z.object({
  fileName: z.string().min(1).max(120).regex(/^[^\\/:*?"<>|]+$/, 'Invalid file name').refine((name) => !Array.from(name).some((c) => c.charCodeAt(0) < 32), { message: 'Control characters not allowed in file name' }),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSize: z.number().int().min(1).max(2 * 1024 * 1024), // max 2MB
}).strict()
export const PackageInput = z.object({
  code: z.string().regex(/^[a-z0-9-]{2,30}$/), name: L, description: L, perks: z.array(L).max(12), maxCourses: z.number().int().min(1).max(6), enabled: z.boolean(), highlight: z.boolean(), sortOrder: z.number().int().optional(),
  /** PERIOD: periodDays per payment (null = one calendar month); LESSONS: lessonCount attended lessons per payment. */
  accessKind: z.enum(['PERIOD', 'LESSONS']).optional(),
  periodDays: z.number().int().min(1).max(366).nullable().optional(),
  lessonCount: z.number().int().min(1).max(500).nullable().optional(),
}).strict().refine((p) => p.accessKind !== 'LESSONS' || (p.lessonCount ?? 0) > 0, { message: 'A lesson-based package needs a lesson count', path: ['lessonCount'] })
export const PackagePatch = z.object({
  code: z.string().regex(/^[a-z0-9-]{2,30}$/).optional(), name: L.optional(), description: L.optional(), perks: z.array(L).max(12).optional(), maxCourses: z.number().int().min(1).max(6).optional(), enabled: z.boolean().optional(), highlight: z.boolean().optional(), sortOrder: z.number().int().optional(),
  accessKind: z.enum(['PERIOD', 'LESSONS']).optional(),
  periodDays: z.number().int().min(1).max(366).nullable().optional(),
  lessonCount: z.number().int().min(1).max(500).nullable().optional(),
}).strict()
/**
 * Roles the Super Admin may grant on the site. PLATFORM_ADMIN is not among them: Super Admin is the owner flag (isOwner),
 * granted and revoked only by the owner-setup command on the server (decision «2026-10 ILMORA — два Super Admin»).
 */
export const ASSIGNABLE_ROLES = ['FINANCE_ADMIN', 'CENTER_ADMIN', 'CENTER_MANAGER', 'TEACHER', 'STUDENT'] as const
export const UserRolesInput = z.object({
  // CENTER_MANAGER (№15): the Super Admin's fallback; the center creates its managers itself (CenterManagersService).
  // May be empty when the account keeps a role this endpoint does not set (owner pair, ministry…); the service checks
  // that the stored list is never empty.
  roles: z.array(z.enum(ASSIGNABLE_ROLES, { message: 'Role cannot be granted here (Super Admin is granted only by owner-setup on the server)' })).max(ASSIGNABLE_ROLES.length),
  centerId: id.nullable().optional(),
  isActive: z.boolean().optional(),
  reason: z.string().min(3).max(300),
}).strict()
export const StudentAdminInput = z.object({ displayName: z.string().min(2).max(60).optional(), district: z.string().max(60).nullable().optional(), preferredLang: z.enum(['uz', 'ru', 'en']).optional() }).strict()

// ───────── studio file uploads (UploadsController) ─────────
/** The browser's file name: kept for the audit trail only, never used as part of the object key. */
const uploadFileName = z.string().min(1).max(160).regex(/^[^\\/:*?"<>|]+$/, 'Invalid file name').refine((name) => !Array.from(name).some((c) => c.charCodeAt(0) < 32), { message: 'Control characters not allowed in file name' })
export const IMAGE_UPLOAD_MAX_BYTES = 8 * 1024 * 1024
export const RESOURCE_FILE_UPLOAD_MAX_BYTES = 50 * 1024 * 1024
/** Resource files: documents and archives only; never html, svg or scripts, which a browser would run from the public URL. */
export const RESOURCE_FILE_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
  'application/x-zip-compressed',
] as const
/** Course images, video thumbnails and channel banners. */
export const ImageUploadUrlInput = z.object({
  fileName: uploadFileName,
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSize: z.number().int().min(1).max(IMAGE_UPLOAD_MAX_BYTES),
}).strict()
export const ResourceFileUploadUrlInput = z.object({
  fileName: uploadFileName,
  contentType: z.enum(RESOURCE_FILE_TYPES),
  fileSize: z.number().int().min(1).max(RESOURCE_FILE_UPLOAD_MAX_BYTES),
}).strict()
