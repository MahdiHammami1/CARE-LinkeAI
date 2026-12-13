import { useState } from 'react'
import { useI18n } from '../../context/I18n'
import { ErrorState, Field, Loading, Modal, Spinner, useAction } from '../../components/ui'
import { AdminHeader, DataTable, Toolbar } from '../../components/admin'
import { ReportStatusBar } from '../shared/Reports'
import { useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData } from '../../lib/adminData'
import { backend } from '../../lib/backend'
import { REPORT_CATEGORIES } from '../../lib/a11y'
import type { Report } from '../../lib/types'

const PRIO_STYLE: Record<string, string> = { low: 'bg-slate-100 text-slate-700', medium: 'bg-sky-100 text-sky-800', high: 'bg-amber-100 text-amber-900', urgent: 'bg-rose-100 text-rose-800' }

export default function AdminReports() {
  const { t, fmtDate } = useI18n()
  const { busy, run } = useAction()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [cat, setCat] = useState('')
  const [selId, setSelId] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const { data, loading, error, reload } = useLive(loadAdminData, [], [...ADMIN_TABLES])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const pm = new Map(data.profiles.map((p) => [p.id, p]))
  const rows = data.reports.filter((r) => (!status || r.status === status) && (!cat || r.category === cat) && (!q || `${r.description} ${pm.get(r.reporter_id)?.full_name}`.toLowerCase().includes(q.toLowerCase())))
  const sel = selId ? data.reports.find((r) => r.id === selId) ?? null : null
  const update = (patch: Partial<Pick<Report, 'status' | 'priority'>>) => run(() => backend.rpc('admin_update_report', { report_id: sel!.id, ...patch }), t('common.saved'))
  const target = sel?.target_user_id ? pm.get(sel.target_user_id) : null
  const booking = sel?.booking_id ? data.bookings.find((b) => b.id === sel.booking_id) : null

  return (
    <div className="space-y-5">
      <AdminHeader title={t('admin.reports')} sub={t('admin.reports_sub')} />
      <Toolbar q={q} setQ={setQ}>
        <select aria-label={t('admin.filter_status')} className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('admin.all_statuses')}</option>{['submitted', 'under_review', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{t(`report.st.${s}`)}</option>)}
        </select>
        <select aria-label={t('report.category')} className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">{t('common.all')}</option>{REPORT_CATEGORIES.map((c) => <option key={c} value={c}>{t(`report.cat.${c}`)}</option>)}
        </select>
      </Toolbar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        onRow={(r) => setSelId(r.id)}
        cols={[
          { key: 'd', label: t('admin.date'), render: (r) => fmtDate(r.created_at, { day: 'numeric', month: 'short' }) },
          { key: 'c', label: t('report.category'), render: (r) => <span className="font-semibold">{t(`report.cat.${r.category}`)}</span> },
          { key: 'u', label: t('admin.reporter'), render: (r) => `${pm.get(r.reporter_id)?.full_name ?? '—'} (${t(`role.${r.reporter_role}`)})` },
          { key: 'x', label: t('report.description'), render: (r) => <span className="line-clamp-1 max-w-xs">{r.description}</span> },
          { key: 'p', label: t('admin.priority'), render: (r) => <span className={`badge ${PRIO_STYLE[r.priority]}`}>{t(`priority.${r.priority}`)}</span> },
          { key: 's', label: t('admin.status'), render: (r) => t(`report.st.${r.status}`) },
        ]}
      />
      <Modal open={!!sel} onClose={() => setSelId(null)} title={sel ? t(`report.cat.${sel.category}`) : ''} wide>
        {sel && (
          <div className="space-y-4 text-sm">
            <ReportStatusBar status={sel.status} />
            <p><span className="text-slate-500">{t('admin.reporter')}:</span> {pm.get(sel.reporter_id)?.full_name} · {pm.get(sel.reporter_id)?.email}</p>
            {target && <p><span className="text-slate-500">{t('admin.reported_user')}:</span> {target.full_name} ({t(`role.${target.role}`)}) · {t(`account.${target.account_status}`)}</p>}
            {booking && <p><span className="text-slate-500">{t('booking.reference')}:</span> {booking.reference} · {t(`status.${booking.status}`)}</p>}
            <p className="rounded-2xl bg-slate-50 p-3 dark:bg-white/5">{sel.description}</p>
            {sel.attachments.length > 0 && <ul>{sel.attachments.map((a, i) => <li key={i}><a className="text-brand-600 underline" href={a.url} target="_blank" rel="noreferrer" download={a.name}>{a.name}</a></li>)}</ul>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('admin.status')}>
                <select className="input" value={sel.status} onChange={(e) => update({ status: e.target.value as Report['status'] })}>{['submitted', 'under_review', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{t(`report.st.${s}`)}</option>)}</select>
              </Field>
              <Field label={t('admin.priority')}>
                <select className="input" value={sel.priority} onChange={(e) => update({ priority: e.target.value as Report['priority'] })}>{['low', 'medium', 'high', 'urgent'].map((s) => <option key={s} value={s}>{t(`priority.${s}`)}</option>)}</select>
              </Field>
            </div>
            <div>
              <h3 className="mb-2 font-bold">{t('admin.conversation_with_user')}</h3>
              <ul className="space-y-2">
                {sel.responses.map((x, i) => <li key={i} className={`rounded-2xl p-3 ${x.author_role === 'admin' ? 'bg-brand-50 dark:bg-brand-900/30' : 'bg-slate-50 dark:bg-white/5'}`}><p className="text-xs text-slate-500">{t(`role.${x.author_role}`)} · {fmtDate(x.created_at)}</p>{x.body}</li>)}
              </ul>
              <div className="mt-2 flex gap-2">
                <input aria-label={t('report.reply')} className="input" value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t('report.reply')} />
                <button className="btn btn-primary" disabled={busy || !reply.trim()} onClick={async () => { if (await run(() => backend.rpc('respond_report', { report_id: sel.id, body: reply }), t('common.saved'))) setReply('') }}>{busy && <Spinner />} {t('msg.send')}</button>
              </div>
            </div>
            {target && target.role !== 'admin' && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-white/5">
                <span className="me-auto self-center text-xs text-slate-500">{t('admin.moderation')}</span>
                {target.account_status === 'active'
                  ? <button className="btn btn-danger" disabled={busy} onClick={() => confirm(t('admin.suspend_confirm')) && run(() => backend.rpc('admin_set_account_status', { user_id: target.id, status: 'suspended' }), t('common.saved'))}>{t('admin.suspend_user')}</button>
                  : <button className="btn btn-outline" disabled={busy} onClick={() => run(() => backend.rpc('admin_set_account_status', { user_id: target.id, status: 'active' }), t('common.saved'))}>{t('admin.reactivate')}</button>}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
