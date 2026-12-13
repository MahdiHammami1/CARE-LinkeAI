import { useState } from 'react'
import { Banknote, CreditCard, Percent, Wallet } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { ErrorState, Loading } from '../../components/ui'
import { AdminHeader, DataTable, Toolbar } from '../../components/admin'
import { Bars, ChartCard, StatTile, lastMonths } from '../../components/charts'
import { useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData } from '../../lib/adminData'
import { formatTND } from '../../lib/pricing'

export default function AdminPayments() {
  const { t, lang, fmtDate } = useI18n()
  const [q, setQ] = useState('')
  const [method, setMethod] = useState('')
  const { data, loading, error, reload } = useLive(loadAdminData, [], [...ADMIN_TABLES])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const pm = new Map(data.profiles.map((p) => [p.id, p]))
  const bm = new Map(data.bookings.map((b) => [b.id, b]))
  const pays = data.payments
  const total = pays.reduce((s, p) => s + p.amount, 0)
  const comm = pays.reduce((s, p) => s + p.commission, 0)
  const locale = lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : 'fr-FR'
  const months = lastMonths(6, locale).map((m) => {
    const mp = pays.filter((p) => p.created_at.slice(0, 7) === m.key)
    return { month: m.label, cash: Math.round(mp.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0)), online: Math.round(mp.filter((p) => p.method === 'online').reduce((s, p) => s + p.amount, 0)) }
  })
  const earners = Object.entries(pays.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.nurse_id]: (acc[p.nurse_id] ?? 0) + p.amount - p.commission }), {}))
    .sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ name: pm.get(id)?.full_name ?? '—', net: Math.round(v) }))
  const rows = pays.filter((p) => (!method || p.method === method) && (!q || `${p.receipt_no} ${bm.get(p.booking_id)?.reference} ${pm.get(p.nurse_id)?.full_name}`.toLowerCase().includes(q.toLowerCase())))

  return (
    <div className="space-y-6">
      <AdminHeader title={t('admin.payments')} sub={t('admin.payments_sub')} />
      <p className="rounded-2xl bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{t('pay.simulated')}</p>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile icon={Wallet} label={t('admin.volume')} value={formatTND(Math.round(total), lang)} hint={t('admin.n_payments', { n: pays.length })} />
        <StatTile icon={Percent} label={t('admin.commissions')} value={formatTND(Math.round(comm), lang)} />
        <StatTile icon={Banknote} label={t('pay.cash')} value={pays.filter((p) => p.method === 'cash').length} />
        <StatTile icon={CreditCard} label={t('pay.online')} value={pays.filter((p) => p.method === 'online').length} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title={t('admin.chart_methods')}><Bars data={months} x="month" series={[{ key: 'cash', name: t('pay.cash') }, { key: 'online', name: t('pay.online') }]} unit="TND" /></ChartCard>
        <ChartCard title={t('admin.chart_earners')}><Bars data={earners} x="name" layout="vertical" series={[{ key: 'net', name: t('earn.total_net') }]} unit="TND" height={280} /></ChartCard>
      </div>
      <Toolbar q={q} setQ={setQ}>
        <select aria-label={t('pay.method')} className="input !w-auto" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">{t('common.all')}</option><option value="cash">{t('pay.cash')}</option><option value="online">{t('pay.online')}</option>
        </select>
      </Toolbar>
      <DataTable
        rows={rows.slice(0, 150)}
        rowKey={(p) => p.id}
        cols={[
          { key: 'r', label: t('pay.receipt_no'), render: (p) => <span className="font-mono text-xs">{p.receipt_no}</span> },
          { key: 'b', label: t('booking.reference'), render: (p) => bm.get(p.booking_id)?.reference ?? '—' },
          { key: 'n', label: t('role.nurse'), render: (p) => pm.get(p.nurse_id)?.full_name },
          { key: 'd', label: t('admin.date'), render: (p) => fmtDate(p.created_at, { day: 'numeric', month: 'short', year: '2-digit' }) },
          { key: 'm', label: t('pay.method'), render: (p) => t(`pay.${p.method}`) },
          { key: 'a', label: t('admin.amount'), render: (p) => <span className="font-bold">{formatTND(p.amount, lang)}</span> },
          { key: 'c', label: t('admin.commission'), render: (p) => formatTND(p.commission, lang) },
          { key: 'e', label: t('admin.nurse_net'), render: (p) => formatTND(Math.round((p.amount - p.commission) * 1000) / 1000, lang) },
        ]}
      />
    </div>
  )
}
