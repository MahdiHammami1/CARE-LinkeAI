import { Activity, Ban, BadgeCheck, CircleCheck, Clock, Flag, Stethoscope, Users, Wallet, TrendingUp } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { ErrorState, Loading } from '../../components/ui'
import { Bars, ChartCard, StatTile, Trend, lastMonths } from '../../components/charts'
import { useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData, pct } from '../../lib/adminData'
import { formatTND } from '../../lib/pricing'
import { ACTIVE_STATUSES } from '../../lib/types'

export default function AdminOverview() {
  const { t, lang } = useI18n()
  const { data, loading, error, reload } = useLive(loadAdminData, [], [...ADMIN_TABLES])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const { profiles, nurses, bookings, payments, reports } = data
  const locale = lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : 'fr-FR'
  const months = lastMonths(6, locale)
  const byMonth = months.map((m) => ({
    month: m.label,
    bookings: bookings.filter((b) => b.created_at.slice(0, 7) === m.key).length,
    users: profiles.filter((p) => p.role !== 'admin' && p.created_at.slice(0, 7) <= m.key).length,
    revenue: Math.round(payments.filter((p) => p.created_at.slice(0, 7) === m.key).reduce((s, p) => s + p.amount, 0)),
  }))
  const thisM = byMonth[5].bookings
  const prevM = byMonth[4].bookings
  const growth = prevM ? Math.round(((thisM - prevM) / prevM) * 100) : 0
  const statuses = ['pending', 'negotiating', 'confirmed', 'on_the_way', 'in_progress', 'completed', 'cancelled', 'rejected', 'expired'] as const
  const byStatus = statuses.map((s) => ({ status: t(`status.${s}`), count: bookings.filter((b) => b.status === s).length }))
  const verified = nurses.filter((n) => n.verification_status === 'verified').length

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-extrabold">{t('admin.overview')}</h1>
        <p className="text-slate-500">{t('admin.overview_sub')}</p>
      </header>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatTile icon={Users} label={t('admin.total_patients')} value={profiles.filter((p) => p.role === 'patient').length} />
        <StatTile icon={Stethoscope} label={t('admin.total_nurses')} value={nurses.length} />
        <StatTile icon={BadgeCheck} label={t('admin.verified_nurses')} value={verified} hint={`${pct(verified, nurses.length)}%`} />
        <StatTile icon={Clock} label={t('admin.pending_verif')} value={nurses.filter((n) => n.verification_status === 'pending').length} tone="text-amber-600" />
        <StatTile icon={Activity} label={t('admin.active_bookings')} value={bookings.filter((b) => ACTIVE_STATUSES.includes(b.status)).length} />
        <StatTile icon={CircleCheck} label={t('admin.completed')} value={bookings.filter((b) => b.status === 'completed').length} tone="text-emerald-600" />
        <StatTile icon={Ban} label={t('admin.cancelled')} value={bookings.filter((b) => b.status === 'cancelled').length} tone="text-slate-500" />
        <StatTile icon={Wallet} label={t('admin.transactions')} value={formatTND(Math.round(payments.reduce((s, p) => s + p.amount, 0)), lang)} hint={t('admin.n_payments', { n: payments.length })} />
        <StatTile icon={Flag} label={t('admin.open_reports')} value={reports.filter((r) => r.status === 'submitted' || r.status === 'under_review').length} tone="text-rose-600" />
        <StatTile icon={TrendingUp} label={t('admin.monthly_growth')} value={`${growth > 0 ? '+' : ''}${growth}%`} hint={t('admin.growth_hint')} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title={t('admin.chart_bookings_month')}><Trend data={byMonth} x="month" y="bookings" name={t('admin.bookings')} /></ChartCard>
        <ChartCard title={t('admin.chart_users_month')}><Trend data={byMonth} x="month" y="users" name={t('admin.users')} /></ChartCard>
        <ChartCard title={t('admin.chart_revenue_month')}><Bars data={byMonth} x="month" series={[{ key: 'revenue', name: t('admin.revenue') }]} unit="TND" /></ChartCard>
        <ChartCard title={t('admin.chart_status')}><Bars data={byStatus} x="status" series={[{ key: 'count', name: t('admin.bookings') }]} layout="vertical" height={300} /></ChartCard>
      </div>
    </div>
  )
}
