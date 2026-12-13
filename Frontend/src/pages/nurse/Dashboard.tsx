import { Link } from 'react-router-dom'
import { Briefcase, CalendarClock, CircleCheck, Hand, Inbox, Star, TrendingUp, Wallet } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { NotificationBell, Section } from '../../components/layout'
import { Avatar, Empty, ErrorState, Skeleton, Toggle, useAction } from '../../components/ui'
import { RequestCard } from '../../components/RequestCard'
import { BookingRow } from '../shared/BookingList'
import { useLive } from '../../lib/api'
import { getNurseWorkload } from '../../lib/nurseData'
import { backend } from '../../lib/backend'
import { formatTND } from '../../lib/pricing'
import { MISSION_STATUSES } from '../../lib/types'

export default function NurseDashboard() {
  const { t, lang } = useI18n()
  const { profile, nurse, userId, refresh } = useAuth()
  const { run } = useAction()
  const { data, loading, error, reload } = useLive(() => getNurseWorkload(userId!), [userId], ['bookings', 'booking_offers', 'payments'])
  const verified = nurse?.verification_status === 'verified'

  const items = data?.items ?? []
  const requests = items.filter((i) => i.booking.status === 'pending' || i.booking.status === 'negotiating')
  const active = items.filter((i) => MISSION_STATUSES.includes(i.booking.status) && i.booking.status !== 'confirmed')
  const upcoming = items.filter((i) => i.booking.status === 'confirmed')
  const completed = items.filter((i) => i.booking.status === 'completed')
  const today = new Date().toDateString()
  const month = new Date().toISOString().slice(0, 7)
  const pays = data?.payments ?? []
  const daily = pays.filter((p) => new Date(p.created_at).toDateString() === today).reduce((s, p) => s + p.amount - p.commission, 0)
  const monthly = pays.filter((p) => p.created_at.slice(0, 7) === month).reduce((s, p) => s + p.amount - p.commission, 0)

  const setOnline = (b: boolean) => run(async () => { await backend.update('nurses', userId!, { is_online: b }); await refresh() }, b ? t('pro.online_toast') : t('pro.offline_toast'))

  return (
    <div>
      <div className="rounded-b-[2rem] bg-gradient-to-br from-navy-800 to-navy-900 px-4 pb-6 pt-[max(env(safe-area-inset-top),1rem)] text-white">
        <div className="flex items-center gap-3">
          <Avatar profile={profile} size={46} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wider text-brand-300">CareLink Pro</p>
            <h1 className="truncate text-xl font-extrabold">{profile?.full_name}</h1>
          </div>
          <NotificationBell to="/nurse/notifications" />
        </div>
        <div className={`mt-4 rounded-3xl p-4 ${nurse?.is_online ? 'bg-brand-600' : 'bg-white/10'}`}>
          <Toggle checked={!!nurse?.is_online} onChange={(b) => verified && setOnline(b)} label={nurse?.is_online ? t('pro.online') : t('pro.offline')} description={verified ? t('pro.online_hint') : t('verif.pending_text')} />
        </div>
      </div>

      {!verified && (
        <div className="px-4 pt-4"><p className="rounded-3xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{nurse?.verification_status === 'rejected' ? t('verif.rejected_text', { note: nurse.verification_note ?? '' }) : t('verif.pending_text')}</p></div>
      )}

      {error && <div className="px-4 pt-4"><ErrorState message={error} onRetry={reload} /></div>}

      <div className="grid grid-cols-2 gap-3 px-4 pt-5">
        {[
          { icon: Inbox, label: t('pro.incoming'), value: requests.length, to: '/nurse/requests', tone: 'text-amber-600' },
          { icon: Briefcase, label: t('pro.active'), value: active.length, to: '/nurse/missions', tone: 'text-brand-600' },
          { icon: CalendarClock, label: t('pro.upcoming'), value: upcoming.length, to: '/nurse/missions', tone: 'text-sky-600' },
          { icon: CircleCheck, label: t('pro.completed'), value: completed.length, to: '/nurse/missions', tone: 'text-emerald-600' },
          { icon: Wallet, label: t('pro.today'), value: formatTND(Math.round(daily), lang), to: '/nurse/profile', tone: 'text-brand-600' },
          { icon: TrendingUp, label: t('pro.month'), value: formatTND(Math.round(monthly), lang), to: '/nurse/profile', tone: 'text-violet-600' },
        ].map((s) => (
          <Link key={s.label} to={s.to} className="card p-4">
            <s.icon className={`h-6 w-6 ${s.tone}`} aria-hidden />
            <p className="mt-2 text-2xl font-extrabold">{loading && !data ? '…' : s.value}</p>
            <p className="text-xs font-medium text-slate-500">{s.label}</p>
          </Link>
        ))}
        <div className="card col-span-2 flex items-center gap-3 p-4">
          <Star className="h-8 w-8 fill-amber-400 text-amber-400" aria-hidden />
          <div><p className="text-2xl font-extrabold">{nurse?.rating_avg || '—'}</p><p className="text-xs text-slate-500">{t('pro.rating', { n: nurse?.rating_count ?? 0 })}</p></div>
          <Link to="/nurse/sign-language" className="btn btn-secondary ms-auto"><Hand className="h-4 w-4" aria-hidden /> {t('home.sign_ai')}</Link>
        </div>
      </div>

      <Section title={t('pro.incoming')} action={<Link to="/nurse/requests" className="text-sm font-semibold text-brand-600">{t('common.see_all')}</Link>}>
        {loading && !data ? <Skeleton className="h-40" /> : requests.length ? (
          <div className="space-y-3">{requests.slice(0, 2).map((i) => <RequestCard key={i.booking.id} item={i} services={data!.services} />)}</div>
        ) : <Empty icon={Inbox} title={t('pro.no_requests')} text={nurse?.is_online ? t('pro.no_requests_hint') : t('pro.go_online')} />}
      </Section>

      {(active.length > 0 || upcoming.length > 0) && (
        <Section title={t('pro.missions')}>
          <ul className="space-y-3">
            {[...active, ...upcoming].slice(0, 4).map((i) => <li key={i.booking.id}><BookingRow b={i.booking} other={i.patient} role="nurse" services={data!.services} /></li>)}
          </ul>
        </Section>
      )}
    </div>
  )
}
