import { Link } from 'react-router-dom'
import { BellOff, CheckCheck } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Empty, ErrorState, PageHeader, Skeleton } from '../../components/ui'
import { useLive } from '../../lib/api'
import { backend } from '../../lib/backend'

export default function Notifications() {
  const { t, fmtDate } = useI18n()
  const { userId } = useAuth()
  const { data, loading, error, reload } = useLive(() => backend.select('notifications', { eq: { user_id: userId! }, order: { column: 'created_at', ascending: false }, limit: 60 }), [userId], ['notifications'])
  const markAll = async () => {
    for (const n of (data ?? []).filter((x) => !x.read)) await backend.update('notifications', n.id, { read: true })
  }
  const title = (kind: string, fallback: string) => (t(`notif.${kind}`) !== `notif.${kind}` ? t(`notif.${kind}`) : fallback)
  return (
    <div>
      <PageHeader title={t('notif.title')} back actions={<button className="btn btn-ghost" onClick={markAll}><CheckCheck className="h-4 w-4" aria-hidden /> {t('notif.mark_all')}</button>} />
      <div className="px-4">
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data ? <Skeleton /> : !data?.length ? <Empty icon={BellOff} title={t('notif.empty')} /> : (
          <ul className="space-y-2">
            {data.map((n) => (
              <li key={n.id}>
                <Link to={n.link} onClick={() => !n.read && backend.update('notifications', n.id, { read: true })} className={`card flex gap-3 p-4 ${n.read ? 'opacity-70' : 'ring-2 ring-brand-500/40'}`}>
                  {!n.read && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-600" aria-label={t('notif.unread')} />}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{title(n.kind, n.title)}</p>
                    <p className="truncate text-sm text-slate-600 dark:text-slate-300">{n.body}</p>
                    <p className="text-xs text-slate-500">{fmtDate(n.created_at)}</p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
