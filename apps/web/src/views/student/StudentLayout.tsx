import { useSyncExternalStore } from 'react'
import { DashboardShell, type DashNavItem } from '../../components/layout/DashboardShell'
import { Icon } from '../../components/ui'
import { useT } from '../../i18n/useT'
import { pendingInvite } from '../../lib/pendingInvite'
import { Link } from '../../lib/router'
import { useCurrentStudent } from '../../store/selectors'
import { useStore } from '../../store/useStore'

const noSubscribe = () => () => undefined

export function StudentLayout() {
  const { t } = useT()
  const student = useCurrentStudent()
  const modules = useStore((s) => s.site.dashboards.student)
  const savedOn = useStore((s) => s.site.features.savedItems)
  const study = t('dash.group.study'), career = t('dash.group.career'), account = t('dash.group.account')
  const all: DashNavItem[] = [
    { id: 'overview', to: '/student', end: true, label: t('dash.overview'), icon: 'grid' },
    { id: 'subscription', to: '/student/subscription', label: t('student.subscription'), icon: 'package', group: study },
    { id: 'courses', to: '/student/courses', label: t('student.courses'), icon: 'book', group: study },
    { id: 'timetable', to: '/student/timetable', label: t('student.timetable'), icon: 'calendar', group: study },
    { id: 'attendance', to: '/student/attendance', label: t('student.attendance'), icon: 'check', group: study },
    { id: 'homework', to: '/student/homework', label: t('hw.mine'), icon: 'edit', group: study },
    { id: 'videos', to: '/student/videos', label: t('student.videos'), icon: 'video', group: study },
    { id: 'resources', to: '/student/resources', label: t('student.resources'), icon: 'file', group: study },
    { id: 'centers', to: '/student/centers', label: t('mycenters.title'), icon: 'building', group: study },
    { id: 'admission', to: '/student/admission', label: t('student.admission'), icon: 'cap', group: study },
    { id: 'questionnaire', to: '/student/questionnaire', label: t('q.title'), icon: 'edit', group: career },
    { id: 'vacancies', to: '/student/vacancies', label: t('st.v.title'), icon: 'briefcase', group: career },
    { id: 'requests', to: '/student/requests', label: t('st.r.title'), icon: 'chat', group: career },
    { id: 'contract-help', to: '/student/contract-help', label: t('st.h.title'), icon: 'shield', group: career },
    { id: 'notifications', to: '/student/notifications', label: t('notif.title'), icon: 'bell', group: account },
    { id: 'consents', to: '/student/consents', label: t('st.c.title'), icon: 'lock', group: account },
    { id: 'saved', to: '/student/saved', label: t('student.saved'), icon: 'bookmark', group: account },
    { id: 'profile', to: '/student/profile', label: t('student.profile'), icon: 'user', group: account },
  ]
  const items = all.filter((it) => (modules.find((m) => m.id === it.id)?.enabled ?? true) && (it.id !== 'saved' || savedOn))
  // A center's invitation opened before signing up waits in this tab: the way back to it (ТЗ 2026-11-18, 4.3).
  // Read on the client only (sessionStorage); the server render and hydration see «no invitation».
  const invited = useSyncExternalStore(noSubscribe, pendingInvite.has, () => false)
  const extra = invited ? <Link to="/invite" className="flex items-center gap-2 rounded-control border border-forest/30 bg-sage/60 px-3 py-2 text-xs font-medium text-forest"><Icon name="bell" className="h-3.5 w-3.5" />{t('invite.pending')}</Link> : undefined
  return <DashboardShell role="student" title={t('dash.studentSpace')} subtitle={student?.profile.displayName} items={items} extra={extra} calm />
}
