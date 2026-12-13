import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CalendarClock, ChevronRight, Hand, MapPin, MessageSquareText, Search, Siren, Sparkles } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { NotificationBell, Section } from '../../components/layout'
import { NurseCard } from '../../components/NurseCard'
import { DynIcon, Empty, ErrorState, Skeleton, StatusBadge, Avatar } from '../../components/ui'
import { usePatientMatching } from '../../lib/usePatientMatching'
import { bookingServiceLabel, getMyBookings, useLive } from '../../lib/api'
import { ACTIVE_STATUSES } from '../../lib/types'
import { formatTND } from '../../lib/pricing'

export default function PatientHome() {
  const { t, svc, fmtDate, lang } = useI18n()
  const { profile, patient, userId } = useAuth()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const { data, loading, error, reload } = usePatientMatching()
  const { data: bookings } = useLive(() => getMyBookings(userId!, 'patient'), [userId], ['bookings'])
  const upcoming = (bookings ?? []).filter((b) => ACTIVE_STATUSES.includes(b.booking.status)).slice(0, 3)

  const nearby = [...(data?.nurses ?? [])].filter((n) => n.availableNow).sort((a, b) => (a.distanceKm ?? 99) - (b.distanceKm ?? 99)).slice(0, 4)
  const recommended = (data?.nurses ?? []).filter((n) => n.match?.eligible).slice(0, 3)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    nav(`/patient/search?q=${encodeURIComponent(q)}`)
  }
  const hour = new Date().getHours()
  const greet = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening')

  return (
    <div>
      <div className="rounded-b-[2rem] bg-gradient-to-br from-brand-600 to-brand-800 px-4 pb-6 pt-[max(env(safe-area-inset-top),1rem)] text-white">
        <div className="flex items-center gap-3">
          <Avatar profile={profile} size={46} />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-brand-100">{greet},</p>
            <h1 className="truncate text-xl font-extrabold">{profile?.full_name.split(' ')[0]} 👋</h1>
          </div>
          <NotificationBell to="/patient/notifications" />
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-sm text-brand-50">
          <MapPin className="h-4 w-4" aria-hidden /> <span className="truncate">{patient?.address}</span>
        </p>
        <form onSubmit={submit} role="search" className="mt-4 flex items-center gap-2 rounded-2xl bg-white p-1.5 ps-4 text-navy-900 shadow-lg">
          <Search className="h-5 w-5 text-slate-400" aria-hidden />
          <label htmlFor="home-search" className="sr-only">
            {t('search.placeholder')}
          </label>
          <input id="home-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search.placeholder')} className="min-h-11 flex-1 bg-transparent outline-none placeholder:text-slate-400" />
          <button className="btn btn-primary">{t('nav.search')}</button>
        </form>
      </div>

      <div className="grid grid-cols-2 gap-3 px-4 pt-5">
        <Link to="/patient/sign-language" className="card flex items-center gap-3 !bg-navy-800 p-4 text-white">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-500">
            <Hand className="h-6 w-6" aria-hidden />
          </span>
          <span className="text-sm font-bold leading-tight">{t('home.sign_ai')}</span>
        </Link>
        <Link to="/patient/messages" className="card flex items-center gap-3 p-4">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-200">
            <MessageSquareText className="h-6 w-6" aria-hidden />
          </span>
          <span className="text-sm font-bold leading-tight">{t('home.ai_comm')}</span>
        </Link>
      </div>

      {upcoming.length > 0 && (
        <Section title={t('home.upcoming')} action={<Link to="/patient/bookings" className="text-sm font-semibold text-brand-600">{t('common.see_all')}</Link>}>
          <ul className="space-y-2">
            {upcoming.map(({ booking: b, other }) => (
              <li key={b.id}>
                <Link to={`/patient/bookings/${b.id}`} className="card flex items-center gap-3 p-4">
                  <CalendarClock className="h-8 w-8 shrink-0 text-brand-600" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{bookingServiceLabel(b, data?.services ?? [], svc)}</p>
                    <p className="truncate text-sm text-slate-500">
                      {other?.full_name} · {fmtDate(b.scheduled_at)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge status={b.status} />
                    <span className="text-xs font-bold">{formatTND(b.agreed_price ?? b.current_price, lang)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={t('home.services')}>
        {loading && !data ? (
          <div className="grid grid-cols-4 gap-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
        ) : (
          <ul className="grid grid-cols-4 gap-2">
            {data?.services.map((s) => (
              <li key={s.id}>
                <Link to={`/patient/search?service=${s.id}`} className="card flex h-full flex-col items-center gap-2 p-3 text-center">
                  <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
                    <DynIcon name={s.icon} className="h-6 w-6" />
                  </span>
                  <span className="text-[11px] font-semibold leading-tight">{svc(s)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {error && (
        <div className="px-4 pt-4">
          <ErrorState message={error} onRetry={reload} />
        </div>
      )}

      <Section title={t('home.recommended')} action={<Sparkles className="h-5 w-5 text-brand-600" aria-hidden />}>
        {loading && !data ? (
          <Skeleton className="h-32" />
        ) : recommended.length ? (
          <div className="space-y-3">
            {recommended.map((n) => (
              <NurseCard key={n.nurse.id} n={n} services={data!.services} />
            ))}
          </div>
        ) : (
          <Empty title={t('search.no_results')} text={t('home.no_recommended')} />
        )}
      </Section>

      <Section title={t('home.nearby')} action={<Link to="/patient/search?view=map" className="flex items-center text-sm font-semibold text-brand-600">{t('search.map')} <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden /></Link>}>
        {loading && !data ? (
          <Skeleton className="h-32" />
        ) : nearby.length ? (
          <div className="space-y-3">
            {nearby.map((n) => (
              <NurseCard key={n.nurse.id} n={n} services={data!.services} compact />
            ))}
          </div>
        ) : (
          <Empty title={t('home.none_nearby')} />
        )}
      </Section>

      <div className="px-4 pt-6">
        <div role="note" className="flex gap-3 rounded-3xl bg-rose-50 p-4 text-sm text-rose-900 dark:bg-rose-900/20 dark:text-rose-100">
          <Siren className="h-6 w-6 shrink-0" aria-hidden />
          <p>{t('safety.not_emergency')}</p>
        </div>
      </div>
    </div>
  )
}
