import { useState } from 'react'
import { useI18n } from '../../context/I18n'
import { ErrorState, Loading, Modal, StatusBadge, useAction } from '../../components/ui'
import { AdminHeader, DataTable, Toolbar } from '../../components/admin'
import { StatusTimeline } from '../../components/booking'
import { bookingServiceLabel, useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData } from '../../lib/adminData'
import { backend } from '../../lib/backend'
import { formatTND } from '../../lib/pricing'
import { ACTIVE_STATUSES, type Booking } from '../../lib/types'

export default function AdminBookings() {
  const { t, svc, fmtDate, fmtTime, lang } = useI18n()
  const { busy, run } = useAction()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [scope, setScope] = useState<'all' | 'active' | 'history'>('all')
  const [sel, setSel] = useState<Booking | null>(null)
  const { data, loading, error, reload } = useLive(async () => ({ ...(await loadAdminData()), offers: await backend.select('booking_offers', { order: { column: 'created_at' } }) }), [], [...ADMIN_TABLES, 'booking_offers', 'booking_status_history'])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const pm = new Map(data.profiles.map((p) => [p.id, p]))
  const rows = data.bookings.filter(
    (b) =>
      (!q || `${b.reference} ${pm.get(b.patient_id)?.full_name} ${pm.get(b.nurse_id)?.full_name}`.toLowerCase().includes(q.toLowerCase())) &&
      (!status || b.status === status) &&
      (scope === 'all' || (scope === 'active') === ACTIVE_STATUSES.includes(b.status)),
  )
  const current = sel ? data.bookings.find((b) => b.id === sel.id) ?? sel : null
  return (
    <div className="space-y-5">
      <AdminHeader title={t('admin.bookings')} sub={t('admin.bookings_sub', { n: rows.length })} />
      <Toolbar q={q} setQ={setQ} placeholder={t('admin.search_booking')}>
        <div className="flex rounded-2xl bg-white p-1 shadow-sm dark:bg-navy-800" role="tablist">
          {(['all', 'active', 'history'] as const).map((s) => <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s)} className={`min-h-9 rounded-xl px-3 text-sm font-semibold ${scope === s ? 'bg-brand-600 text-white' : ''}`}>{t(`admin.scope_${s}`)}</button>)}
        </div>
        <select aria-label={t('admin.filter_status')} className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('admin.all_statuses')}</option>
          {['pending', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'in_progress', 'completed', 'cancelled', 'rejected', 'expired'].map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
        </select>
      </Toolbar>
      <DataTable
        rows={rows.slice(0, 200)}
        rowKey={(r) => r.id}
        onRow={setSel}
        cols={[
          { key: 'r', label: t('booking.reference'), render: (b) => <span className="font-mono text-xs font-semibold">{b.reference}</span> },
          { key: 's', label: t('admin.service'), render: (b) => bookingServiceLabel(b, data.services, svc) },
          { key: 'p', label: t('role.patient'), render: (b) => pm.get(b.patient_id)?.full_name },
          { key: 'n', label: t('role.nurse'), render: (b) => pm.get(b.nurse_id)?.full_name },
          { key: 'd', label: t('admin.date'), render: (b) => fmtDate(b.scheduled_at, { day: 'numeric', month: 'short', year: '2-digit' }) },
          { key: 'e', label: t('admin.estimate'), render: (b) => formatTND(b.estimated_price, lang) },
          { key: 'a', label: t('offer.agreed'), render: (b) => <span className="font-bold">{b.agreed_price != null ? formatTND(b.agreed_price, lang) : '—'}</span> },
          { key: 'o', label: t('admin.offers'), render: (b) => data.offers.filter((o) => o.booking_id === b.id).length },
          { key: 'st', label: t('admin.status'), render: (b) => <StatusBadge status={b.status} /> },
        ]}
      />
      <Modal open={!!current} onClose={() => setSel(null)} title={current?.reference ?? ''} wide>
        {current && (
          <div className="grid gap-6 text-sm md:grid-cols-2">
            <div className="space-y-3">
              <p><span className="text-slate-500">{t('admin.service')}:</span> {bookingServiceLabel(current, data.services, svc)}</p>
              <p><span className="text-slate-500">{t('role.patient')}:</span> {pm.get(current.patient_id)?.full_name}</p>
              <p><span className="text-slate-500">{t('role.nurse')}:</span> {pm.get(current.nurse_id)?.full_name}</p>
              <p><span className="text-slate-500">{t('book.address')}:</span> {current.address}</p>
              <p><span className="text-slate-500">{t('admin.assisted')}:</span> {current.assisted ? t('common.yes') : t('common.no')}</p>
              <h3 className="pt-2 font-bold">{t('offer.history')}</h3>
              <ul className="space-y-1">
                {data.offers.filter((o) => o.booking_id === current.id).map((o) => (
                  <li key={o.id} className="flex justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-white/5"><span>{t(`role.${o.author_role}`)} · {formatTND(o.amount, lang)} · {fmtDate(o.created_at, { day: 'numeric', month: 'short' })} {fmtTime(o.created_at)}</span><span className="font-semibold">{t(`offer.status.${o.status}`)}</span></li>
                ))}
              </ul>
              {ACTIVE_STATUSES.includes(current.status) && (
                <button className="btn btn-danger" disabled={busy} onClick={() => confirm(t('booking.cancel_confirm')) && run(() => backend.rpc('cancel_booking', { booking_id: current.id, reason: 'admin' }), t('booking.cancelled_toast'))}>{t('admin.force_cancel')}</button>
              )}
            </div>
            <div>
              <h3 className="mb-3 font-bold">{t('booking.timeline')}</h3>
              <StatusTimeline booking={current} history={data.history.filter((h) => h.booking_id === current.id).sort((a, b) => a.created_at.localeCompare(b.created_at))} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
