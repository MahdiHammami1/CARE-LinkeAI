import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { usePrefs } from '../../context/Prefs'
import { ErrorState, Loading, Spinner, useAction } from '../../components/ui'
import { AdminHeader } from '../../components/admin'
import { getSettings, useLive } from '../../lib/api'
import { backend } from '../../lib/backend'
import type { Lang, MatchingWeights } from '../../lib/types'

export default function AdminSettings() {
  const { t, lang, setLang, fmtDate } = useI18n()
  const { theme, setTheme } = usePrefs()
  const { busy, run } = useAction()
  const { data, loading, error, reload } = useLive(async () => ({ settings: await getSettings(), audit: await backend.select('audit_logs', { order: { column: 'created_at', ascending: false }, limit: 30 }) }), [], ['app_settings', 'audit_logs'])
  const [w, setW] = useState<MatchingWeights | null>(null)
  useEffect(() => {
    if (data) setW(data.settings.matching_weights)
  }, [data?.settings]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading && !data) return <Loading />
  if (error || !data || !w) return <ErrorState message={error ?? ''} onRetry={reload} />
  const total = Object.values(w).reduce((a, b) => a + b, 0)

  return (
    <div className="space-y-6">
      <AdminHeader title={t('admin.settings')} />
      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-bold">{t('admin.matching_weights')}</h2>
        <p className="text-sm text-slate-500">{t('admin.matching_hint')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {(Object.keys(w) as (keyof MatchingWeights)[]).map((k) => (
            <label key={k} className="block">
              <span className="label">{t(`weight.${k}`)} — {Math.round((w[k] / (total || 1)) * 100)}%</span>
              <input type="range" min={0} max={0.5} step={0.05} value={w[k]} onChange={(e) => setW({ ...w, [k]: +e.target.value })} className="w-full accent-brand-600" />
            </label>
          ))}
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('admin_update_settings', { patch: { matching_weights: w } }), t('common.saved'))}>{busy && <Spinner />} {t('common.save')}</button>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-bold">{t('admin.display')}</h2>
        <div className="flex flex-wrap gap-2">{(['fr', 'ar', 'en'] as Lang[]).map((l) => <button key={l} className="chip" aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}</div>
        <div className="flex flex-wrap gap-2">{(['light', 'dark', 'system'] as const).map((th) => <button key={th} className="chip" aria-pressed={theme === th} onClick={() => setTheme(th)}>{t(`settings.theme_${th}`)}</button>)}</div>
      </section>

      <section className="card p-6">
        <h2 className="mb-3 text-lg font-bold">{t('admin.audit')}</h2>
        <ul className="divide-y divide-slate-100 text-sm dark:divide-white/5">
          {data.audit.map((a) => <li key={a.id} className="flex justify-between gap-3 py-2"><span><code className="text-xs">{a.action}</code> · {a.entity}</span><span className="text-slate-500">{fmtDate(a.created_at)}</span></li>)}
          {!data.audit.length && <li className="py-2 text-slate-500">—</li>}
        </ul>
      </section>

      {backend.resetDemo && (
        <section className="card space-y-2 p-6">
          <h2 className="text-lg font-bold">{t('demo.title')}</h2>
          <p className="text-sm text-slate-500">{t('common.demo_backend')}</p>
          <button className="btn btn-outline text-rose-600" onClick={() => confirm(t('demo.reset_confirm')) && backend.resetDemo!()}><RotateCcw className="h-4 w-4" aria-hidden /> {t('demo.reset')}</button>
        </section>
      )}
    </div>
  )
}
