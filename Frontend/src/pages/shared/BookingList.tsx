import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarX } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Avatar, Empty, ErrorState, PageHeader, Skeleton, StatusBadge } from '../../components/ui'
import { bookingServiceLabel, getMyBookings, getServices, useLive } from '../../lib/api'
import { ACTIVE_STATUSES, type Booking, type Profile } from '../../lib/types'
import { formatTND } from '../../lib/pricing'

export function BookingRow({ b, other, role, services }: { b: Booking; other: Profile | null; role: 'patient' | 'nurse'; services: { id: string }[] }) {
  const { svc, fmtDate, lang } = useI18n()
  const base = role === 'patient' ? '/patient/bookings' : ['pending', 'negotiating'].includes(b.status) ? '/nurse/requests' : '/nurse/missions'
  return (
    <Link to={`${base}/${b.id}`} className="card flex items-center gap-3 p-4">
      <Avatar profile={other} size={48} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{bookingServiceLabel(b, services as never, svc as never)}</p>
        <p className="truncate text-sm text-slate-500">{other?.full_name} · {b.is_immediate ? '⚡ ' : ''}{fmtDate(b.scheduled_at)}</p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <StatusBadge status={b.status} />
        <span className="text-sm font-bold">{formatTND(b.agreed_price ?? b.current_price, lang)}</span>
      </div>
    </Link>
  )
}

export default function BookingList({ role }: { role: 'patient' | 'nurse' }) {
  const { t } = useI18n()
  const { userId } = useAuth()
  const [tab, setTab] = useState<'active' | 'past'>('active')
  const { data, loading, error, reload } = useLive(async () => ({ list: await getMyBookings(userId!, role), services: await getServices(true) }), [userId], ['bookings'])
  const list = (data?.list ?? []).filter((x) => (tab === 'active' ? ACTIVE_STATUSES.includes(x.booking.status) || (x.booking.status === 'completed' && role === 'patient' && !x.booking.patient_confirmed_at) : !ACTIVE_STATUSES.includes(x.booking.status)))
  return (
    <div>
      <PageHeader title={t('nav.bookings')} />
      <div className="px-4">
        <div className="mb-4 grid grid-cols-2 rounded-2xl bg-white p-1 shadow-sm dark:bg-navy-800" role="tablist">
          {(['active', 'past'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-11 rounded-xl font-semibold ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
              {t(`bookings.${k}`)}
            </button>
          ))}
        </div>
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data ? (
          <div className="space-y-3"><Skeleton /><Skeleton /><Skeleton /></div>
        ) : list.length === 0 ? (
          <Empty icon={CalendarX} title={t('bookings.empty')} action={role === 'patient' ? <Link className="btn btn-primary" to="/patient/search">{t('home.find_nurse')}</Link> : undefined} />
        ) : (
          <ul className="space-y-3">
            {list.map(({ booking, other }) => (
              <li key={booking.id}><BookingRow b={booking} other={other} role={role} services={data!.services} /></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
