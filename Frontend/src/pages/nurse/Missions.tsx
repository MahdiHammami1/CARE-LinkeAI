import { useState } from 'react'
import { Briefcase } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Empty, ErrorState, PageHeader, Skeleton } from '../../components/ui'
import { BookingRow } from '../shared/BookingList'
import { useLive } from '../../lib/api'
import { getNurseWorkload } from '../../lib/nurseData'

type Tab = 'active' | 'upcoming' | 'done'

export default function NurseMissions() {
  const { t } = useI18n()
  const { userId } = useAuth()
  const [tab, setTab] = useState<Tab>('active')
  const { data, loading, error, reload } = useLive(() => getNurseWorkload(userId!), [userId], ['bookings'])
  const items = data?.items ?? []
  const list = items
    .filter((i) =>
      tab === 'active' ? ['on_the_way', 'arrived', 'in_progress'].includes(i.booking.status)
      : tab === 'upcoming' ? i.booking.status === 'confirmed'
      : ['completed', 'cancelled', 'rejected', 'expired'].includes(i.booking.status),
    )
    .sort((a, b) => (tab === 'done' ? b.booking.scheduled_at.localeCompare(a.booking.scheduled_at) : a.booking.scheduled_at.localeCompare(b.booking.scheduled_at)))
  return (
    <div>
      <PageHeader title={t('nav.missions')} />
      <div className="px-4">
        <div className="mb-4 grid grid-cols-3 rounded-2xl bg-white p-1 shadow-sm dark:bg-navy-800" role="tablist">
          {(['active', 'upcoming', 'done'] as Tab[]).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-11 rounded-xl text-sm font-semibold ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>{t(`missions.${k}`)}</button>
          ))}
        </div>
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data ? <Skeleton /> : list.length ? (
          <ul className="space-y-3">{list.map((i) => <li key={i.booking.id}><BookingRow b={i.booking} other={i.patient} role="nurse" services={data!.services} /></li>)}</ul>
        ) : <Empty icon={Briefcase} title={t('missions.empty')} />}
      </div>
    </div>
  )
}
