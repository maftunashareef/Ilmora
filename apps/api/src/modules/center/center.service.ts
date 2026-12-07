import { Injectable } from '@nestjs/common'
import { normalizeUzPhone, subscriptionAccess } from '@ilmora/shared'
import { randomToken } from '../../common/crypto'
import { AppError } from '../../common/errors'
import { isCalendarDate, isoToDateColumn, localDate } from '../../common/time'
import type { Prisma } from '../../generated/prisma/client'
import { PrismaService } from '../../infra/prisma/prisma.service'
import type { RequestActor } from '../../infra/tenancy/tenant-context'
import { AttendanceService } from '../attendance/attendance.service'
import { AuditService } from '../audit/audit.service'
import { toTeacher } from '../catalog/catalog.service'
import type { CenterProfileInput, CenterTeacherInput, CenterTeacherPatch } from '../manage/manage.schemas'
import { NotificationsService } from '../notifications/notifications.service'
import { SessionsService } from '../sessions/sessions.service'

type Json = Prisma.InputJsonValue
const DEFAULT_TZ = 'Asia/Tashkent'

/**
 * The Educational Center workspace: everything is scoped to the administrator's own center (`actor.centerId`).
 * Courses and groups are delegated to ManageService, which already restricts center admins to their center.
 */
@Injectable()
export class CenterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly attendance: AttendanceService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The administrator's center (never another one). */
  async own(tenantId: string, actor: RequestActor) {
    if (!actor.centerId) throw AppError.forbidden('Your account is not linked to a center', { code: 'center_required' })
    const center = await this.prisma.client.center.findFirst({ where: { tenantId, id: actor.centerId } })
    if (!center) throw AppError.notFound('Center')
    return center
  }

  /** Writes are refused while the center is blocked or rejected (reads still work so the administrator sees why). */
  private assertWritable(center: { status: string }) {
    if (center.status === 'BLOCKED' || center.status === 'REJECTED') throw AppError.forbidden('This center is blocked', { code: 'center_blocked' })
  }

  /** The Super Admin acts on any center through its own twin routes (admin-center.controller.ts) and is trusted. */
  private isPlatformAdmin(actor: RequestActor) {
    return actor.roles.includes('PLATFORM_ADMIN')
  }

  /**
   * Touching a registered teacher's account (inviting, editing a linked profile) needs a center the Super Admin has
   * approved: a center that is still waiting can be registered by anyone and must not reach other people's accounts.
   */
  private assertApproved(center: { status: string }, actor: RequestActor) {
    this.assertWritable(center)
    if (center.status !== 'ACTIVE' && !this.isPlatformAdmin(actor)) throw AppError.forbidden('The center is not approved yet', { code: 'center_not_approved' })
  }

  private profile(c: { id: string; slug: string; name: string; kind: string; pendingName?: string | null; district: unknown; description: unknown; tone: string; address: string | null; phoneE164: string | null; status: string; approvedAt: Date | null; blockedAt: Date | null; blockReason: string | null; lat: number | null; lng: number | null; geoRadiusM: number | null; checkInBeforeMin: number; absenceAfterMin: number; createdAt: Date }) {
    return {
      id: c.id, slug: c.slug, name: c.name, kind: c.kind, pendingName: c.pendingName ?? null, district: c.district, description: c.description, tone: c.tone, address: c.address, phone: c.phoneE164,
      status: c.status, approvedAt: c.approvedAt, blockedAt: c.blockedAt, blockReason: c.blockReason, createdAt: c.createdAt,
      checkIn: { lat: c.lat, lng: c.lng, geoRadiusM: c.geoRadiusM, checkInBeforeMin: c.checkInBeforeMin, absenceAfterMin: c.absenceAfterMin },
    }
  }

  async overview(tenantId: string, actor: RequestActor) {
    const center = await this.own(tenantId, actor)
    const today = localDate(new Date(), DEFAULT_TZ)
    const [teachers, courses, groups, students, sessions] = await Promise.all([
      this.prisma.client.teacherProfile.count({ where: { tenantId, centerId: center.id } }),
      this.prisma.client.course.count({ where: { tenantId, centerId: center.id } }),
      this.prisma.client.group.count({ where: { tenantId, course: { centerId: center.id } } }),
      this.prisma.client.enrollment.findMany({ where: { tenantId, status: 'ACTIVE', course: { centerId: center.id } }, select: { studentId: true }, distinct: ['studentId'] }),
      this.todaySessions(tenantId, center.id, today),
    ])
    return { center: this.profile(center), counts: { teachers, courses, groups, students: students.length }, today: sessions }
  }

  /** Today's lessons at the center with roster, check-in and absence counts (for the overview and the attendance page). */
  private async todaySessions(tenantId: string, centerId: string, date: string) {
    const rows = await this.prisma.client.lessonSession.findMany({
      where: { tenantId, date: isoToDateColumn(date), course: { centerId } },
      include: { course: { select: { id: true, title: true, teacherId: true, teacher: { select: { name: true } } } }, group: { select: { id: true, name: true, room: true, timezone: true } }, attendance: { select: { status: true } } },
      orderBy: { startsAt: 'asc' },
    })
    const groupIds = [...new Set(rows.map((r) => r.groupId))]
    const roster = groupIds.length ? await this.prisma.client.enrollment.groupBy({ by: ['groupId'], where: { tenantId, groupId: { in: groupIds }, status: 'ACTIVE' }, _count: { _all: true } }) : []
    const size = new Map(roster.map((r) => [r.groupId, r._count._all]))
    return rows.map((s) => ({
      session: SessionsService.toDto(s),
      courseTitle: s.course.title,
      courseId: s.course.id,
      teacherName: s.course.teacher.name,
      group: { id: s.group.id, name: s.group.name, room: s.group.room },
      roster: size.get(s.groupId) ?? 0,
      present: s.attendance.filter((a) => a.status === 'PRESENT').length,
      absent: s.attendance.filter((a) => a.status === 'ABSENT').length,
    }))
  }

  async attendanceDay(tenantId: string, actor: RequestActor, date?: string) {
    const center = await this.own(tenantId, actor)
    if (date && !isCalendarDate(date)) throw AppError.invalid('validation_failed', 'Not a date')
    const day = date ?? localDate(new Date(), DEFAULT_TZ)
    return { date: day, sessions: await this.todaySessions(tenantId, center.id, day) }
  }

  async updateProfile(tenantId: string, actor: RequestActor, input: CenterProfileInput) {
    const center = await this.own(tenantId, actor)
    this.assertWritable(center)
    const data: Record<string, unknown> = {}
    for (const k of ['kind', 'tone', 'address', 'lat', 'lng', 'geoRadiusM', 'checkInBeforeMin', 'absenceAfterMin'] as const) if (input[k] !== undefined) data[k] = input[k]
    // After approval the public name is part of what the Super Admin vouched for: a new name waits for approval (the
    // current one stays on the site), so an approved center cannot rename itself into a well-known one.
    let renameRequested = false
    if (input.name !== undefined && input.name !== center.name) {
      if (center.status === 'ACTIVE' && !this.isPlatformAdmin(actor)) {
        if (input.name !== center.pendingName) Object.assign(data, { pendingName: input.name, pendingNameAt: new Date() })
        renameRequested = input.name !== center.pendingName
      } else Object.assign(data, { name: input.name, pendingName: null, pendingNameAt: null })
    } else if (input.name !== undefined && center.pendingName) Object.assign(data, { pendingName: null, pendingNameAt: null })
    for (const k of ['district', 'description'] as const) if (input[k] !== undefined) data[k] = input[k] as Json
    if (input.phone !== undefined) {
      if (input.phone === null || input.phone === '') data.phoneE164 = null
      else {
        const phone = normalizeUzPhone(input.phone)
        if (!phone.ok) throw AppError.invalid('invalid_phone', 'Invalid phone number')
        data.phoneE164 = phone.e164
      }
    }
    // A location check needs all three values; clearing one clears the check.
    const lat = input.lat !== undefined ? input.lat : center.lat
    const lng = input.lng !== undefined ? input.lng : center.lng
    const radius = input.geoRadiusM !== undefined ? input.geoRadiusM : center.geoRadiusM
    if ((lat == null || lng == null || radius == null) && (input.lat !== undefined || input.lng !== undefined || input.geoRadiusM !== undefined)) Object.assign(data, { lat: lat ?? null, lng: lng ?? null, geoRadiusM: lat != null && lng != null ? radius : null })
    const updated = await this.prisma.client.center.update({ where: { id: center.id }, data: data as Prisma.CenterUncheckedUpdateInput })
    // Every field that changed goes to the audit log, not only the check-in settings.
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    for (const k of Object.keys(data)) {
      const was = (center as Record<string, unknown>)[k]
      const now = (updated as Record<string, unknown>)[k]
      if (JSON.stringify(was) !== JSON.stringify(now)) { before[k] = was ?? null; after[k] = now ?? null }
    }
    await this.audit.record({ action: 'center.profile', entityType: 'Center', entityId: center.id, before: before as Json, after: after as Json })
    if (renameRequested) {
      await this.notifications.safely('center.renameRequested', async () => {
        const owners = await this.notifications.ownerIds(tenantId)
        await this.notifications.notify({ tenantId, userIds: owners, type: 'center.renameRequested', params: { centerName: center.name, newName: input.name ?? '', centerId: center.id }, dedupeKey: `center-rename:${center.id}:${updated.pendingNameAt?.toISOString() ?? ''}` })
      })
    }
    return this.profile(updated)
  }

  /** The center's standing QR code (created on first use). */
  async qr(tenantId: string, actor: RequestActor) {
    let center = await this.own(tenantId, actor)
    if (!center.checkInCode) center = await this.prisma.client.center.update({ where: { id: center.id }, data: { checkInCode: randomToken(16), checkInCodeRotatedAt: new Date() } })
    return { code: center.checkInCode!, url: await this.attendance.centerQrUrl(center.checkInCode!), rotatedAt: center.checkInCodeRotatedAt }
  }

  /** The live code for the center's screen: changes every 20 seconds, a photo of it is dead within 40 (center-code.ts). */
  async liveQr(tenantId: string, actor: RequestActor) {
    const center = await this.own(tenantId, actor)
    return this.attendance.centerLiveQr(center)
  }

  /** New code: printed copies of the old one stop working immediately, and so does every live code already shown. */
  async rotateQr(tenantId: string, actor: RequestActor) {
    const center = await this.own(tenantId, actor)
    this.assertWritable(center)
    const updated = await this.prisma.client.center.update({ where: { id: center.id }, data: { checkInCode: randomToken(16), checkInCodeRotatedAt: new Date(), checkInKeyVersion: { increment: 1 } } })
    await this.audit.record({ action: 'center.qr_rotate', entityType: 'Center', entityId: center.id })
    return { code: updated.checkInCode!, url: await this.attendance.centerQrUrl(updated.checkInCode!), rotatedAt: updated.checkInCodeRotatedAt }
  }

  // ───────── teachers ─────────

  async teachers(tenantId: string, actor: RequestActor) {
    const center = await this.own(tenantId, actor)
    const rows = await this.prisma.client.teacherProfile.findMany({
      where: { tenantId, centerId: center.id },
      include: { user: { select: { id: true, login: true, isActive: true } }, _count: { select: { courses: true } } },
      orderBy: { name: 'asc' },
    })
    return rows.map((t) => ({ ...toTeacher(t), account: t.user ? { id: t.user.id, login: t.user.login, isActive: t.user.isActive } : null, courses: t._count.courses }))
  }

  /**
   * Adds a teacher. Without a login, a profile is created to be linked later. With `login`, a center administrator only
   * sends an invitation: the registered teacher joins after accepting it (respondInvite), so nobody can take a teacher
   * or rewrite their profile without consent. The answer is the same whether the login exists, is taken or disabled, so
   * the form cannot be used to find out who is registered. Needs an approved center. The Super Admin links directly.
   */
  async addTeacher(tenantId: string, actor: RequestActor, input: CenterTeacherInput) {
    const center = await this.own(tenantId, actor)
    this.assertWritable(center)
    const base = { name: input.name, title: (input.title ?? {}) as Json, bio: (input.bio ?? {}) as Json, tagline: (input.tagline ?? {}) as Json, expertise: input.expertise ?? [], avatarUrl: input.avatarUrl ?? null }
    if (input.login) {
      this.assertApproved(center, actor)
      const login = input.login.normalize('NFKC').trim().toLowerCase()
      const user = await this.prisma.client.user.findUnique({ where: { tenantId_login: { tenantId, login } }, include: { teacherProfile: true } })
      if (this.isPlatformAdmin(actor)) return this.linkDirectly(tenantId, center, user, login, input, base)
      // A center administrator only invites; the answer is the same whatever the login turned out to be.
      const eligible = !!user && user.roles.includes('TEACHER') && user.isActive && !user.teacherProfile?.centerId
      if (user && eligible) await this.invite(tenantId, actor, center, user.id)
      return { invited: true as const }
    }
    const profile = await this.prisma.client.teacherProfile.create({ data: { tenantId, centerId: center.id, slug: await this.freeSlug(tenantId, input.name), ...base } })
    await this.audit.record({ action: 'center.teacher_create', entityType: 'TeacherProfile', entityId: profile.id, after: { centerId: center.id } })
    return toTeacher(profile)
  }

  /** One invitation per center and teacher: a pending or declined one is not sent again (no notification spam). */
  private async invite(tenantId: string, actor: RequestActor, center: { id: string; name: string }, userId: string) {
    const existing = await this.prisma.client.teacherInvite.findFirst({ where: { tenantId, centerId: center.id, userId } })
    if (existing && existing.status !== 'ACCEPTED') return
    const invite = existing
      ? await this.prisma.client.teacherInvite.update({ where: { id: existing.id }, data: { status: 'PENDING', respondedAt: null, invitedById: actor.id, createdAt: new Date() } })
      : await this.prisma.client.teacherInvite.create({ data: { tenantId, centerId: center.id, userId, invitedById: actor.id } })
    await this.audit.record({ action: 'center.teacher_invite', entityType: 'TeacherInvite', entityId: invite.id, after: { centerId: center.id, userId } })
    await this.notifications.safely('center.teacherInvited', () => this.notifications.notify({ tenantId, userIds: [userId], type: 'center.teacherInvited', params: { centerName: center.name, centerId: center.id, inviteId: invite.id }, dedupeKey: `teacher-invite:${invite.id}:${invite.createdAt.toISOString()}` }))
  }

  /** The Super Admin links a registered teacher at once (the earlier behaviour, kept for the owner only). */
  private async linkDirectly(
    tenantId: string,
    center: { id: string; name: string },
    user: Prisma.UserGetPayload<{ include: { teacherProfile: true } }> | null,
    login: string,
    input: CenterTeacherInput,
    base: { name: string; title: Json; bio: Json; tagline: Json; expertise: string[]; avatarUrl: string | null },
  ) {
    if (!user || !user.roles.includes('TEACHER')) throw AppError.notFound('Teacher account', { code: 'teacher_login_not_found' })
    if (!user.isActive) throw AppError.invalid('account_disabled', 'This account is disabled')
    if (user.teacherProfile?.centerId && user.teacherProfile.centerId !== center.id) throw AppError.conflict('teacher_elsewhere', 'This teacher already belongs to another center')
    const profile = user.teacherProfile
      ? await this.prisma.client.teacherProfile.update({ where: { id: user.teacherProfile.id }, data: { centerId: center.id, ...(input.title ? { title: input.title as Json } : {}), ...(input.expertise ? { expertise: input.expertise } : {}) }, includeDeleted: true } as never) as Awaited<ReturnType<typeof this.prisma.client.teacherProfile.update>>
      : await this.prisma.client.teacherProfile.create({ data: { tenantId, userId: user.id, centerId: center.id, slug: await this.freeSlug(tenantId, login), ...base } })
    await this.prisma.client.user.update({ where: { id: user.id }, data: { centerId: user.centerId ?? center.id } })
    await this.audit.record({ action: 'center.teacher_link', entityType: 'TeacherProfile', entityId: profile.id, after: { centerId: center.id, userId: user.id } })
    await this.notifications.safely('center.teacherLinked', () => this.notifications.notify({ tenantId, userIds: [user.id], type: 'center.teacherLinked', params: { centerName: center.name, centerId: center.id }, dedupeKey: `teacher-linked:${profile.id}:${center.id}` }))
    return toTeacher(profile)
  }

  // ───────── the teacher's side of an invitation ─────────

  /** Pending invitations of the signed-in teacher from approved centers. */
  async myInvites(tenantId: string, actor: RequestActor) {
    const rows = await this.prisma.client.teacherInvite.findMany({
      where: { tenantId, userId: actor.id, status: 'PENDING', center: { status: 'ACTIVE', deletedAt: null } },
      include: { center: { select: { id: true, name: true, slug: true } } },
      orderBy: { createdAt: 'desc' },
    })
    return rows.map((r) => ({ id: r.id, centerId: r.center.id, centerName: r.center.name, centerSlug: r.center.slug, createdAt: r.createdAt }))
  }

  /** The teacher accepts (joins the center) or declines an invitation addressed to them. */
  async respondInvite(tenantId: string, actor: RequestActor, id: string, accept: boolean) {
    const invite = await this.prisma.client.teacherInvite.findFirst({ where: { tenantId, id, userId: actor.id, status: 'PENDING' }, include: { center: true } })
    if (!invite) throw AppError.notFound('Invitation')
    const now = new Date()
    if (!accept) {
      await this.prisma.client.teacherInvite.update({ where: { id }, data: { status: 'DECLINED', respondedAt: now } })
      await this.audit.record({ action: 'center.teacher_invite_decline', entityType: 'TeacherInvite', entityId: id, after: { centerId: invite.centerId } })
      return { ok: true }
    }
    const center = invite.center
    if (center.status !== 'ACTIVE' || center.deletedAt) throw AppError.forbidden('The center is not approved', { code: 'center_not_approved' })
    const user = await this.prisma.client.user.findFirst({ where: { tenantId, id: actor.id }, include: { teacherProfile: true } })
    if (!user || !user.isActive || !user.roles.includes('TEACHER')) throw AppError.forbidden('Only a teacher account can accept an invitation')
    if (user.teacherProfile?.centerId && user.teacherProfile.centerId !== center.id) throw AppError.conflict('teacher_elsewhere', 'You already belong to another center')
    const profile = user.teacherProfile
      ? await this.prisma.client.teacherProfile.update({ where: { id: user.teacherProfile.id }, data: { centerId: center.id }, includeDeleted: true } as never) as Awaited<ReturnType<typeof this.prisma.client.teacherProfile.update>>
      : await this.prisma.client.teacherProfile.create({ data: { tenantId, userId: user.id, centerId: center.id, slug: await this.freeSlug(tenantId, user.login ?? user.displayName), name: user.displayName, title: {}, bio: {}, tagline: {}, expertise: [] } })
    await this.prisma.client.user.update({ where: { id: user.id }, data: { centerId: user.centerId ?? center.id } })
    await this.prisma.client.teacherInvite.update({ where: { id }, data: { status: 'ACCEPTED', respondedAt: now } })
    await this.audit.record({ action: 'center.teacher_link', entityType: 'TeacherProfile', entityId: profile.id, after: { centerId: center.id, userId: user.id, inviteId: id } })
    await this.notifications.safely('center.teacherJoined', async () => {
      const admins = await this.notifications.centerAdminIds(tenantId, center.id)
      await this.notifications.notify({ tenantId, userIds: admins, type: 'center.teacherJoined', params: { teacherName: profile.name, centerId: center.id }, dedupeKey: `teacher-joined:${id}:${now.toISOString()}` })
    })
    return toTeacher(profile)
  }

  async updateTeacher(tenantId: string, actor: RequestActor, id: string, input: CenterTeacherPatch) {
    const center = await this.own(tenantId, actor)
    this.assertWritable(center)
    const existing = await this.prisma.client.teacherProfile.findFirst({ where: { tenantId, id, centerId: center.id } })
    if (!existing) throw AppError.notFound('Teacher')
    // A profile behind somebody's own account is edited only by an approved center; placeholders can be prepared before.
    if (existing.userId) this.assertApproved(center, actor)
    const data: Record<string, unknown> = {}
    for (const k of ['name', 'expertise', 'avatarUrl'] as const) if (input[k] !== undefined) data[k] = input[k]
    for (const k of ['title', 'bio', 'tagline'] as const) if (input[k] !== undefined) data[k] = input[k] as Json
    const updated = await this.prisma.client.teacherProfile.update({ where: { id }, data: data as Prisma.TeacherProfileUncheckedUpdateInput })
    // The account name belongs to the person: the center edits the public profile, never the name of the account.
    await this.audit.record({ action: 'center.teacher_update', entityType: 'TeacherProfile', entityId: id, after: { fields: Object.keys(data) } })
    return toTeacher(updated)
  }

  /** Detaches a teacher from the center (the profile and account stay); refused while the teacher still has courses here. */
  async removeTeacher(tenantId: string, actor: RequestActor, id: string) {
    const center = await this.own(tenantId, actor)
    this.assertWritable(center)
    const existing = await this.prisma.client.teacherProfile.findFirst({ where: { tenantId, id, centerId: center.id } })
    if (!existing) throw AppError.notFound('Teacher')
    const courses = await this.prisma.client.course.count({ where: { tenantId, teacherId: id, centerId: center.id } })
    if (courses > 0) throw AppError.conflict('in_use', 'Reassign or archive the teacher’s courses first')
    await this.prisma.client.teacherProfile.update({ where: { id }, data: { centerId: null } })
    if (existing.userId) {
      const user = await this.prisma.client.user.findFirst({ where: { id: existing.userId }, select: { centerId: true, roles: true } })
      if (user?.centerId === center.id && !user.roles.includes('CENTER_ADMIN')) await this.prisma.client.user.update({ where: { id: existing.userId }, data: { centerId: null } })
    }
    await this.audit.record({ action: 'center.teacher_unlink', entityType: 'TeacherProfile', entityId: id, before: { centerId: center.id } })
    return { ok: true }
  }

  // ───────── students ─────────

  /** Students enrolled in the center's groups with their subscription state and attendance totals at this center. */
  async students(tenantId: string, actor: RequestActor) {
    const center = await this.own(tenantId, actor)
    const enrollments = await this.prisma.client.enrollment.findMany({
      where: { tenantId, status: 'ACTIVE', course: { centerId: center.id } },
      include: { student: { select: { id: true, displayName: true, district: true, phoneE164: true, isActive: true } }, group: { select: { id: true, name: true } }, course: { select: { id: true, title: true } }, subscription: { select: { status: true, kind: true, currentPeriodEnd: true, lessonsTotal: true, lessonsUsed: true, graceEndsAt: true, blockReason: true } } },
      orderBy: { enrolledAt: 'asc' },
    })
    const studentIds = [...new Set(enrollments.map((e) => e.studentId))]
    const records = studentIds.length
      ? await this.prisma.client.attendanceRecord.groupBy({ by: ['studentId', 'status'], where: { tenantId, studentId: { in: studentIds }, session: { course: { centerId: center.id } } }, _count: { _all: true } })
      : []
    const totals = new Map<string, { present: number; absent: number; excused: number }>()
    for (const r of records) {
      const t = totals.get(r.studentId) ?? { present: 0, absent: 0, excused: 0 }
      if (r.status === 'PRESENT') t.present += r._count._all
      else if (r.status === 'ABSENT') t.absent += r._count._all
      else t.excused += r._count._all
      totals.set(r.studentId, t)
    }
    const byStudent = new Map<string, { id: string; displayName: string; district: string | null; phoneMasked: string | null; isActive: boolean; groups: { id: string; name: string; courseId: string; courseTitle: unknown }[]; subscription: ReturnType<typeof subscriptionAccess> & { status: string; kind: string } | null; attendance: { present: number; absent: number; excused: number } }>()
    for (const e of enrollments) {
      const cur = byStudent.get(e.studentId) ?? {
        id: e.student.id, displayName: e.student.displayName, district: e.student.district, phoneMasked: e.student.phoneE164 ? e.student.phoneE164.replace(/(\+998\d{2})\d{5}(\d{2})/, '$1*****$2') : null, isActive: e.student.isActive,
        groups: [], subscription: { ...subscriptionAccess(e.subscription), status: e.subscription.status, kind: e.subscription.kind }, attendance: totals.get(e.studentId) ?? { present: 0, absent: 0, excused: 0 },
      }
      cur.groups.push({ id: e.group.id, name: e.group.name, courseId: e.course.id, courseTitle: e.course.title })
      byStudent.set(e.studentId, cur)
    }
    return [...byStudent.values()]
  }

  private async freeSlug(tenantId: string, base: string): Promise<string> {
    const root = base.toLowerCase().replace(/ş/g, 'sh').replace(/ç/g, 'ch').replace(/ö/g, 'o').replace(/ğ/g, 'g').normalize('NFKD').replace(/[‘’'`ʻ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'teacher'
    for (let n = 0; n < 50; n++) {
      const slug = n === 0 ? root : `${root}-${n + 1}`
      if (!(await this.prisma.client.teacherProfile.findFirst({ where: { tenantId, slug }, select: { id: true }, includeDeleted: true } as never))) return slug
    }
    return `${root}-${Date.now().toString(36)}`
  }
}
