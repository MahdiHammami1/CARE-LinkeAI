import { Link } from 'react-router-dom'
import { MessagesSquare } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Avatar, Empty, ErrorState, PageHeader, Skeleton } from '../../components/ui'
import { getConversations, useLive } from '../../lib/api'

export default function Messages({ role }: { role: 'patient' | 'nurse' }) {
  const { t, fmtTime, fmtDate } = useI18n()
  const { userId } = useAuth()
  const { data, loading, error, reload } = useLive(() => getConversations(userId!, role), [userId], ['messages', 'conversations'])
  const preview = (kind: string, body: string) => (kind === 'text' || kind === 'sign' || kind === 'pictogram' ? body : `[${t(`msg.kind.${kind}`)}]`)
  return (
    <div>
      <PageHeader title={t('nav.messages')} />
      <div className="px-4">
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data ? (
          <div className="space-y-2"><Skeleton /><Skeleton /></div>
        ) : !data?.length ? (
          <Empty icon={MessagesSquare} title={t('msg.empty')} text={t('msg.empty_hint')} />
        ) : (
          <ul className="card divide-y divide-slate-100 overflow-hidden dark:divide-white/5">
            {data.map(({ conversation: c, other, last, unread }) => {
              const today = last && new Date(last.created_at).toDateString() === new Date().toDateString()
              return (
                <li key={c.id}>
                  <Link to={`/${role}/messages/${c.id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50 dark:hover:bg-white/5">
                    <Avatar profile={other} size={52} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className={`truncate ${unread ? 'font-extrabold' : 'font-semibold'}`}>{other?.full_name}</p>
                        {last && <span className="shrink-0 text-xs text-slate-500">{today ? fmtTime(last.created_at) : fmtDate(last.created_at, { day: 'numeric', month: 'short' })}</span>}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <p className={`truncate text-sm ${unread ? 'font-semibold text-navy-900 dark:text-white' : 'text-slate-500'}`}>{last ? `${last.sender_id === userId ? t('msg.you') + ': ' : ''}${preview(last.kind, last.body)}` : t('msg.start')}</p>
                        {unread > 0 && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-brand-600 px-1.5 text-xs font-bold text-white" aria-label={t('common.unread', { n: unread })}>{unread}</span>}
                      </div>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
