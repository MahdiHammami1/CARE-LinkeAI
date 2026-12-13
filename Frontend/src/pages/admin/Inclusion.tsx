import { Accessibility, Clock, Hand, HeartHandshake, MapPinned, ShieldAlert } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { ErrorState, Loading } from '../../components/ui'
import { AdminHeader } from '../../components/admin'
import { Bars, ChartCard, StatTile } from '../../components/charts'
import { MapView } from '../../components/MapView'
import { useLive } from '../../lib/api'
import { ADMIN_TABLES, loadAdminData, pct } from '../../lib/adminData'
import { A11Y_GROUPS } from '../../lib/a11y'

const K_ANON = 3 // groups smaller than this are suppressed to protect privacy

export default function AdminInclusion() {
  const { t } = useI18n()
  const { data, loading, error, reload } = useLive(loadAdminData, [], [...ADMIN_TABLES])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />
  const patientIds = new Set(data.profiles.filter((p) => p.role === 'patient').map((p) => p.id))
  const prefs = data.prefs.filter((p) => patientIds.has(p.user_id))
  const users = prefs.filter((p) => p.modes.length > 0)
  const groupOf = (modes: string[]) => A11Y_GROUPS.filter((g) => g.modes.some((m) => modes.includes(m))).map((g) => g.key)
  const byGroup = A11Y_GROUPS.map((g) => ({ group: t(`a11y.group.${g.key}`), users: users.filter((u) => groupOf(u.modes).includes(g.key)).length }))

  const ended = data.bookings.filter((b) => ['completed', 'cancelled', 'rejected', 'expired'].includes(b.status))
  const completion = [...A11Y_GROUPS.map((g) => g.key), 'none'].map((k) => {
    const bs = ended.filter((b) => (k === 'none' ? groupOf(b.accessibility_requirements).length === 0 : groupOf(b.accessibility_requirements).includes(k)))
    return { mode: k === 'none' ? t('inclusion.no_mode') : t(`a11y.group.${k}`), rate: bs.length >= K_ANON ? pct(bs.filter((b) => b.status === 'completed').length, bs.length) : 0, n: bs.length }
  })
  const signUses = data.ai.length
  const a11yReports = data.reports.filter((r) => r.category === 'accessibility' || r.category === 'communication').length
  const cities = ['Tunis', 'Ariana', 'Ben Arous', 'La Manouba'].map((c) => ({ city: c, nurses: data.nurses.filter((n) => n.city === c && n.verification_status === 'verified').length, patients: data.patients.filter((p) => p.city === c).length }))
  const durations = data.bookings.filter((b) => b.status === 'completed').map((b) => {
    const h = data.history.filter((x) => x.booking_id === b.id)
    const start = h.find((x) => x.status === 'pending')?.created_at
    const end = h.find((x) => x.status === 'completed')?.created_at
    return start && end ? (new Date(end).getTime() - new Date(start).getTime()) / 3600000 : null
  }).filter((x): x is number => x != null && x > 0)
  const avgH = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0
  const assisted = data.bookings.filter((b) => b.assisted).length

  return (
    <div className="space-y-6">
      <AdminHeader title={t('admin.inclusion')} sub={t('admin.inclusion_sub')} />
      <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-900 dark:bg-brand-900/30 dark:text-brand-100">{t('inclusion.privacy', { k: K_ANON })}</p>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatTile icon={Accessibility} label={t('inclusion.users_with_features')} value={users.length} hint={`${pct(users.length, prefs.length)}% ${t('inclusion.of_patients')}`} />
        <StatTile icon={Hand} label={t('inclusion.sign_usage')} value={signUses} hint={t('admin.anonymized')} />
        <StatTile icon={ShieldAlert} label={t('inclusion.a11y_reports')} value={a11yReports} tone="text-rose-600" />
        <StatTile icon={Clock} label={t('inclusion.avg_completion')} value={`${avgH.toFixed(1)} h`} hint={t('inclusion.avg_completion_hint')} />
        <StatTile icon={HeartHandshake} label={t('inclusion.assisted')} value={`${pct(assisted, data.bookings.length)}%`} hint={t('inclusion.assisted_hint', { a: assisted, i: data.bookings.length - assisted })} />
        <StatTile icon={MapPinned} label={t('inclusion.coverage')} value={`${cities.filter((c) => c.nurses > 0).length}/4`} hint={t('inclusion.coverage_hint')} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title={t('inclusion.chart_groups')}><Bars data={byGroup} x="group" series={[{ key: 'users', name: t('admin.users') }]} layout="vertical" height={260} /></ChartCard>
        <ChartCard title={t('inclusion.chart_completion')} footer={t('inclusion.suppressed', { k: K_ANON })}><Bars data={completion} x="mode" series={[{ key: 'rate', name: t('inclusion.completion_rate') }]} unit="%" layout="vertical" height={260} /></ChartCard>
        <ChartCard title={t('inclusion.chart_coverage')}><Bars data={cities} x="city" series={[{ key: 'nurses', name: t('admin.verified_nurses') }, { key: 'patients', name: t('admin.total_patients') }]} /></ChartCard>
        <ChartCard title={t('inclusion.map')}>
          <MapView label={t('inclusion.map')} height={240} markers={data.nurses.filter((n) => n.verification_status === 'verified').map((n) => ({ id: n.id, pos: [n.base_lat, n.base_lng] as [number, number], kind: 'nurse' as const, initials: '+' }))} />
        </ChartCard>
      </div>
      <section className="card overflow-x-auto p-5">
        <h3 className="mb-3 font-bold">{t('inclusion.table')}</h3>
        <table className="w-full text-sm">
          <thead><tr className="text-start text-xs uppercase text-slate-500"><th className="py-2 text-start">{t('inclusion.mode')}</th><th className="text-start">{t('inclusion.bookings')}</th><th className="text-start">{t('inclusion.completion_rate')}</th></tr></thead>
          <tbody>{completion.map((c) => <tr key={c.mode} className="border-t border-slate-100 dark:border-white/5"><td className="py-2">{c.mode}</td><td>{c.n}</td><td>{c.n >= K_ANON ? `${c.rate}%` : t('inclusion.too_few')}</td></tr>)}</tbody>
        </table>
      </section>
    </div>
  )
}
