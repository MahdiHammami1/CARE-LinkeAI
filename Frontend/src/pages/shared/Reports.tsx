import { useState } from 'react'
import { FlagOff, Plus, Send } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Empty, ErrorState, PageHeader, Skeleton, Spinner, useAction } from '../../components/ui'
import { ReportModal } from '../../components/ReportModal'
import { backend } from '../../lib/backend'
import { useLive } from '../../lib/api'
import type { Report } from '../../lib/types'

const STEPS: Report['status'][] = ['submitted', 'under_review', 'resolved', 'closed']

export function ReportStatusBar({ status }: { status: Report['status'] }) {
  const { t } = useI18n()
  const idx = STEPS.indexOf(status)
  return (
    <ol className="flex gap-1" aria-label={t('report.status')}>
      {STEPS.map((s, i) => (
        <li key={s} className="flex-1" aria-current={i === idx ? 'step' : undefined}>
          <div className={`h-1.5 rounded-full ${i <= idx ? 'bg-brand-600' : 'bg-slate-200 dark:bg-white/10'}`} />
          <span className={`mt-1 block text-[10px] font-semibold ${i === idx ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500'}`}>{t(`report.st.${s}`)}</span>
        </li>
      ))}
    </ol>
  )
}

export default function Reports() {
  const { t, fmtDate } = useI18n()
  const { userId } = useAuth()
  const [open, setOpen] = useState(false)
  const [reply, setReply] = useState<Record<string, string>>({})
  const { busy, run } = useAction()
  const { data, loading, error, reload } = useLive(() => backend.select('reports', { eq: { reporter_id: userId! }, order: { column: 'created_at', ascending: false } }), [userId], ['reports'])
  return (
    <div>
      <PageHeader title={t('report.my_reports')} back actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden /> {t('report.new')}</button>} />
      <div className="space-y-3 px-4 pb-6">
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data ? <Skeleton /> : !data?.length ? <Empty icon={FlagOff} title={t('report.empty')} /> : data.map((r) => (
          <article key={r.id} className="card space-y-3 p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold">{t(`report.cat.${r.category}`)}</p>
                <p className="text-xs text-slate-500">{fmtDate(r.created_at)}</p>
              </div>
              <span className={`badge ${r.priority === 'high' || r.priority === 'urgent' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>{t(`priority.${r.priority}`)}</span>
            </div>
            <ReportStatusBar status={r.status} />
            <p className="text-sm">{r.description}</p>
            {r.responses.length > 0 && (
              <ul className="space-y-2">
                {r.responses.map((x, i) => (
                  <li key={i} className={`rounded-2xl p-3 text-sm ${x.author_role === 'admin' ? 'bg-brand-50 dark:bg-brand-900/30' : 'bg-slate-50 dark:bg-white/5'}`}>
                    <p className="text-xs font-semibold text-slate-500">{x.author_role === 'admin' ? t('report.support') : t('msg.you')} · {fmtDate(x.created_at)}</p>
                    {x.body}
                  </li>
                ))}
              </ul>
            )}
            {r.status !== 'closed' && (
              <div className="flex gap-2">
                <label className="sr-only" htmlFor={`r-${r.id}`}>{t('report.reply')}</label>
                <input id={`r-${r.id}`} className="input" placeholder={t('report.reply')} value={reply[r.id] ?? ''} onChange={(e) => setReply({ ...reply, [r.id]: e.target.value })} />
                <button className="btn btn-primary w-12 shrink-0 !px-0" aria-label={t('msg.send')} disabled={busy || !reply[r.id]?.trim()} onClick={async () => { if (await run(() => backend.rpc('respond_report', { report_id: r.id, body: reply[r.id] }))) setReply({ ...reply, [r.id]: '' }) }}>
                  {busy ? <Spinner /> : <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden />}
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
      <ReportModal open={open} onClose={() => setOpen(false)} />
    </div>
  )
}
