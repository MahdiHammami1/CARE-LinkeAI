import { Inbox } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Empty, ErrorState, PageHeader, Skeleton } from '../../components/ui'
import { RequestCard } from '../../components/RequestCard'
import { useLive } from '../../lib/api'
import { getNurseWorkload } from '../../lib/nurseData'

export default function NurseRequests() {
  const { t } = useI18n()
  const { userId, nurse } = useAuth()
  const { data, loading, error, reload } = useLive(() => getNurseWorkload(userId!), [userId], ['bookings', 'booking_offers'])
  const list = (data?.items ?? []).filter((i) => i.booking.status === 'pending' || i.booking.status === 'negotiating').sort((a, b) => b.booking.created_at.localeCompare(a.booking.created_at))
  return (
    <div>
      <PageHeader title={t('nav.requests')} subtitle={t('pro.requests_sub')} />
      <div className="space-y-3 px-4">
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data ? <><Skeleton className="h-48" /><Skeleton className="h-48" /></> : list.length ? list.map((i) => <RequestCard key={i.booking.id} item={i} services={data!.services} />) : (
          <Empty icon={Inbox} title={t('pro.no_requests')} text={nurse?.is_online ? t('pro.no_requests_hint') : t('pro.go_online')} />
        )}
      </div>
    </div>
  )
}
