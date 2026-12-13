import { useState } from 'react'
import { FileText } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { Avatar, ErrorState, Field, Loading, Modal, Stars, VerifiedBadge, useAction } from '../../components/ui'
import { AccountBadge, AdminHeader, DataTable, Toolbar } from '../../components/admin'
import { useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData, pct } from '../../lib/adminData'
import { backend } from '../../lib/backend'

export default function AdminNurses() {
  const { t, svc } = useI18n()
  const { busy, run } = useAction()
  const [q, setQ] = useState('')
  const [verif, setVerif] = useState('')
  const [selId, setSelId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const { data, loading, error, reload } = useLive(async () => ({ ...(await loadAdminData()), docs: await backend.select('nurse_documents'), specs: await backend.select('nurse_specialties') }), [], [...ADMIN_TABLES, 'nurse_documents'])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const pm = new Map(data.profiles.map((p) => [p.id, p]))
  const rows = data.nurses
    .filter((n) => pm.has(n.id))
    .filter((n) => (!q || pm.get(n.id)!.full_name.toLowerCase().includes(q.toLowerCase()) || n.city.toLowerCase().includes(q.toLowerCase())) && (!verif || n.verification_status === verif))
    .sort((a, b) => (a.verification_status === 'pending' ? -1 : 0) - (b.verification_status === 'pending' ? -1 : 0))
  const stats = (id: string) => {
    const bs = data.bookings.filter((b) => b.nurse_id === id)
    const done = bs.filter((b) => b.status === 'completed').length
    const canc = bs.filter((b) => b.status === 'cancelled').length
    const reps = data.reports.filter((r) => r.target_user_id === id).length
    return { total: bs.length, done, cancRate: pct(canc, bs.length), reps }
  }
  const sel = selId ? data.nurses.find((n) => n.id === selId) ?? null : null
  const selP = sel ? pm.get(sel.id)! : null
  const decide = (decision: 'verified' | 'rejected') => run(async () => { await backend.rpc('admin_verify_nurse', { nurse_id: sel!.id, decision, note }); setNote('') }, t('common.saved'))

  return (
    <div className="space-y-5">
      <AdminHeader title={t('admin.nurses')} sub={t('admin.nurses_sub')} />
      <Toolbar q={q} setQ={setQ}>
        <select aria-label={t('admin.filter_status')} className="input !w-auto" value={verif} onChange={(e) => setVerif(e.target.value)}>
          <option value="">{t('admin.all_statuses')}</option>
          {['pending', 'verified', 'rejected'].map((s) => <option key={s} value={s}>{t(`verif.${s}`)}</option>)}
        </select>
      </Toolbar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        onRow={(n) => setSelId(n.id)}
        cols={[
          { key: 'n', label: t('auth.full_name'), render: (n) => <span className="flex items-center gap-3"><Avatar profile={pm.get(n.id)} size={32} /><span className="font-semibold">{pm.get(n.id)!.full_name}</span></span> },
          { key: 'c', label: t('common.city'), render: (n) => n.city },
          { key: 'y', label: t('nurse.years'), render: (n) => n.years_experience },
          { key: 'v', label: t('admin.verification'), render: (n) => <VerifiedBadge status={n.verification_status} /> },
          { key: 'r', label: t('admin.rating'), render: (n) => <Stars value={n.rating_avg} count={n.rating_count} /> },
          { key: 'd', label: t('admin.completed'), render: (n) => stats(n.id).done },
          { key: 'x', label: t('admin.cancel_rate'), render: (n) => `${stats(n.id).cancRate}%` },
          { key: 'o', label: t('admin.online'), render: (n) => (n.is_online ? '🟢' : '⚪') },
          { key: 's', label: t('admin.status'), render: (n) => <AccountBadge status={pm.get(n.id)!.account_status} /> },
        ]}
      />
      <Modal open={!!sel} onClose={() => setSelId(null)} title={selP?.full_name ?? ''} wide>
        {sel && selP && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-3"><Avatar profile={selP} size={56} /><VerifiedBadge status={sel.verification_status} /><AccountBadge status={selP.account_status} /><Stars value={sel.rating_avg} count={sel.rating_count} /></div>
            <p>{sel.bio}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div><h3 className="mb-1 font-bold">{t('nurse.qualifications')}</h3><ul className="list-inside list-disc">{sel.qualifications.map((x) => <li key={x}>{x}</li>)}</ul></div>
              <div><h3 className="mb-1 font-bold">{t('nurse.specialties')}</h3><p>{data.specs.filter((s) => s.nurse_id === sel.id).map((s) => svc(data.services.find((x) => x.id === s.service_id))).join(', ')}</p></div>
              <div><h3 className="mb-1 font-bold">{t('nurse.a11y_skills')}</h3><p>{sel.accessibility_skills.map((s) => t(`skill.${s}`)).join(', ') || '—'}</p></div>
              <div><h3 className="mb-1 font-bold">{t('admin.quality')}</h3><p>{t('admin.quality_line', { ...stats(sel.id) })}</p></div>
            </div>
            <div>
              <h3 className="mb-2 font-bold">{t('pro.documents')}</h3>
              <ul className="space-y-1">
                {data.docs.filter((d) => d.nurse_id === sel.id).map((d) => (
                  <li key={d.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5">
                    <span className="flex items-center gap-2"><FileText className="h-4 w-4" aria-hidden /> {t(`doc.${d.kind}`)} — {d.file_path.startsWith('data:') || d.file_path.startsWith('http') ? <a className="text-brand-600 underline" href={d.file_path} target="_blank" rel="noreferrer" download={d.file_name}>{d.file_name}</a> : <span>{d.file_name} <span className="text-xs text-slate-500">({t('admin.demo_file')})</span></span>}</span>
                    <span className="font-semibold">{t(`docst.${d.status}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Field label={t('admin.verif_note')}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex flex-wrap justify-end gap-2">
              {selP.account_status === 'active'
                ? <button className="btn btn-outline text-rose-600" disabled={busy} onClick={() => run(() => backend.rpc('admin_set_account_status', { user_id: sel.id, status: 'suspended' }), t('common.saved'))}>{t('admin.suspend')}</button>
                : <button className="btn btn-outline" disabled={busy} onClick={() => run(() => backend.rpc('admin_set_account_status', { user_id: sel.id, status: 'active' }), t('common.saved'))}>{t('admin.reactivate')}</button>}
              <button className="btn btn-danger" disabled={busy || sel.verification_status === 'rejected'} onClick={() => decide('rejected')}>{t('admin.reject_verif')}</button>
              <button className="btn btn-primary" disabled={busy || sel.verification_status === 'verified'} onClick={() => decide('verified')}>{t('admin.approve_verif')}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
