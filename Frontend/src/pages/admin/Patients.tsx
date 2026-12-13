import { useState } from 'react'
import { useI18n } from '../../context/I18n'
import { Avatar, ErrorState, Loading, Modal, StatusBadge, useAction } from '../../components/ui'
import { AccountBadge, AdminHeader, DataTable, Toolbar } from '../../components/admin'
import { bookingServiceLabel, useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData } from '../../lib/adminData'
import { backend } from '../../lib/backend'
import { formatTND } from '../../lib/pricing'
import type { Profile } from '../../lib/types'

export default function AdminPatients() {
  const { t, svc, fmtDate, lang } = useI18n()
  const { busy, run } = useAction()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [city, setCity] = useState('')
  const [sel, setSel] = useState<Profile | null>(null)
  const { data, loading, error, reload } = useLive(loadAdminData, [], [...ADMIN_TABLES])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const rows = data.profiles
    .filter((p) => p.role === 'patient')
    .filter((p) => (!q || `${p.full_name} ${p.email} ${p.phone}`.toLowerCase().includes(q.toLowerCase())) && (!status || p.account_status === status) && (!city || data.patients.find((x) => x.id === p.id)?.city === city))
  const cities = [...new Set(data.patients.map((p) => p.city))]
  const selBookings = sel ? data.bookings.filter((b) => b.patient_id === sel.id) : []
  const setAccount = (p: Profile, s: 'active' | 'suspended') => run(() => backend.rpc('admin_set_account_status', { user_id: p.id, status: s }), t('common.saved'))

  return (
    <div className="space-y-5">
      <AdminHeader title={t('admin.patients')} sub={t('admin.patients_sub', { n: rows.length })} />
      <Toolbar q={q} setQ={setQ}>
        <select aria-label={t('admin.filter_status')} className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('admin.all_statuses')}</option><option value="active">{t('account.active')}</option><option value="suspended">{t('account.suspended')}</option>
        </select>
        <select aria-label={t('common.city')} className="input !w-auto" value={city} onChange={(e) => setCity(e.target.value)}>
          <option value="">{t('admin.all_cities')}</option>{cities.map((c) => <option key={c}>{c}</option>)}
        </select>
      </Toolbar>
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        onRow={setSel}
        cols={[
          { key: 'n', label: t('auth.full_name'), render: (p) => <span className="flex items-center gap-3"><Avatar profile={p} size={32} /><span className="font-semibold">{p.full_name}</span>{p.is_demo && <span className="badge bg-slate-100 text-slate-600">demo</span>}</span> },
          { key: 'e', label: t('auth.email'), render: (p) => p.email },
          { key: 'c', label: t('common.city'), render: (p) => data.patients.find((x) => x.id === p.id)?.city ?? '—' },
          { key: 'b', label: t('admin.bookings'), render: (p) => data.bookings.filter((b) => b.patient_id === p.id).length },
          { key: 'a', label: t('admin.a11y_features'), render: (p) => (data.prefs.find((x) => x.user_id === p.id)?.modes.length ? '✓' : '—') },
          { key: 's', label: t('admin.status'), render: (p) => <AccountBadge status={p.account_status} /> },
          { key: 'd', label: t('admin.joined'), render: (p) => fmtDate(p.created_at, { day: 'numeric', month: 'short', year: 'numeric' }) },
        ]}
      />
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel?.full_name ?? ''} wide>
        {sel && (
          <div className="space-y-4">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <p><span className="text-slate-500">{t('auth.email')}:</span> {sel.email}</p>
              <p><span className="text-slate-500">{t('auth.phone')}:</span> {sel.phone}</p>
              <p><span className="text-slate-500">{t('book.address')}:</span> {data.patients.find((x) => x.id === sel.id)?.address}</p>
              <p><span className="text-slate-500">{t('admin.status')}:</span> <AccountBadge status={sel.account_status} /></p>
            </div>
            <p className="rounded-2xl bg-slate-50 p-3 text-xs text-slate-500 dark:bg-white/5">{t('admin.privacy_note')}</p>
            <h3 className="font-bold">{t('admin.booking_history')} ({selBookings.length})</h3>
            <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
              {selBookings.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5">
                  <span>{b.reference} · {bookingServiceLabel(b, data.services, svc)} · {fmtDate(b.scheduled_at, { day: 'numeric', month: 'short' })}</span>
                  <span className="flex items-center gap-2"><StatusBadge status={b.status} /> {formatTND(b.agreed_price ?? b.current_price, lang)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              {sel.account_status === 'active'
                ? <button className="btn btn-danger" disabled={busy} onClick={async () => { await setAccount(sel, 'suspended'); setSel(null) }}>{t('admin.suspend')}</button>
                : <button className="btn btn-primary" disabled={busy} onClick={async () => { await setAccount(sel, 'active'); setSel(null) }}>{t('admin.reactivate')}</button>}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
