import { useEffect, useState } from 'react'
import { Activity, Bot, Gauge, Hand } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { DemoBadge, ErrorState, Field, Loading, Modal, Spinner, useAction } from '../../components/ui'
import { AdminHeader, DataTable } from '../../components/admin'
import { Bars, ChartCard, StatTile } from '../../components/charts'
import { ValidationBadge } from '../../components/SignVideoPlayer'
import { getSettings, getVocabulary, useLive } from '../../lib/api'
import { aiConfigured, aiHealth } from '../../lib/ai'
import { backend } from '../../lib/backend'
import { pct } from '../../lib/adminData'
import type { SignVocabulary } from '../../lib/types'

export default function AdminAI() {
  const { t, sign } = useI18n()
  const { busy, run } = useAction()
  const [health, setHealth] = useState<{ ok: boolean; model_version?: string } | null>(null)
  const [edit, setEdit] = useState<SignVocabulary | null>(null)
  const [threshold, setThreshold] = useState(0.7)
  const { data, loading, error, reload } = useLive(async () => ({ vocab: await getVocabulary(), settings: await getSettings(), ai: await backend.select('ai_interactions') }), [], ['sign_language_vocabulary', 'app_settings', 'ai_interactions'])
  useEffect(() => {
    aiHealth().then(setHealth)
  }, [])
  useEffect(() => {
    if (data) setThreshold(data.settings.ai_confidence_threshold)
  }, [data?.settings.ai_confidence_threshold]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} onRetry={reload} />

  const { ai } = data
  const kinds = ['sign_to_text', 'speech_to_sign', 'transcribe'] as const
  const byKind = kinds.map((k) => ({ kind: t(`ai.kind.${k}`), success: ai.filter((x) => x.kind === k && x.success).length, failed: ai.filter((x) => x.kind === k && !x.success).length }))
  const conf = ai.filter((x) => x.confidence != null)
  const buckets = ['<50%', '50–70%', '70–85%', '≥85%'].map((label, i) => ({ label, n: conf.filter((x) => { const c = x.confidence!; return i === 0 ? c < 0.5 : i === 1 ? c >= 0.5 && c < 0.7 : i === 2 ? c >= 0.7 && c < 0.85 : c >= 0.85 }).length }))

  return (
    <div className="space-y-6">
      <AdminHeader title={t('admin.ai')} sub={t('admin.ai_sub')} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile icon={Bot} label={t('admin.ai_status')} value={health?.ok ? t('admin.ai_online') : aiConfigured() ? t('admin.ai_offline') : t('admin.ai_demo')} tone={health?.ok ? 'text-emerald-600' : 'text-amber-600'} hint={aiConfigured() ? 'VITE_AI_API_URL' : t('admin.ai_not_configured')} />
        <StatTile icon={Activity} label={t('admin.model_version')} value={<span className="text-lg">{health?.model_version ?? data.settings.ai_model_version}</span>} />
        <StatTile icon={Hand} label={t('admin.vocab_size')} value={data.vocab.length} hint={t('admin.validated_n', { n: data.vocab.filter((v) => v.validation_status === 'validated').length })} />
        <StatTile icon={Gauge} label={t('admin.success_rate')} value={`${pct(ai.filter((x) => x.success).length, ai.length)}%`} hint={t('admin.n_interactions', { n: ai.length })} />
      </div>
      {!health?.ok && <div className="flex items-center gap-2"><DemoBadge /> <p className="text-sm text-slate-500">{t('admin.ai_demo_text')}</p></div>}

      <section className="card space-y-3 p-6">
        <h2 className="text-lg font-bold">{t('admin.threshold')}</h2>
        <div className="flex items-center gap-4">
          <input aria-label={t('admin.threshold')} type="range" min={0.3} max={0.95} step={0.05} value={threshold} onChange={(e) => setThreshold(+e.target.value)} className="flex-1 accent-brand-600" />
          <span className="w-14 text-xl font-extrabold">{Math.round(threshold * 100)}%</span>
          <button className="btn btn-primary" disabled={busy} onClick={() => run(() => backend.rpc('admin_update_settings', { patch: { ai_confidence_threshold: threshold } }), t('common.saved'))}>{busy && <Spinner />} {t('common.save')}</button>
        </div>
        <p className="text-sm text-slate-500">{t('admin.threshold_hint')}</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title={t('admin.chart_ai_usage')} footer={t('admin.anonymized')}><Bars data={byKind} x="kind" series={[{ key: 'success', name: t('admin.success') }, { key: 'failed', name: t('admin.failed') }]} /></ChartCard>
        <ChartCard title={t('admin.chart_confidence')} footer={t('admin.anonymized')}><Bars data={buckets} x="label" series={[{ key: 'n', name: t('admin.predictions') }]} /></ChartCard>
      </div>

      <h2 className="text-lg font-bold">{t('admin.vocabulary')}</h2>
      <DataTable
        rows={data.vocab}
        rowKey={(v) => v.id}
        onRow={(v) => setEdit({ ...v })}
        cols={[
          { key: 'p', label: '', render: (v) => <span className="text-2xl" aria-hidden>{v.pictogram}</span> },
          { key: 'l', label: t('admin.label'), render: (v) => <span className="font-semibold">{sign(v)}</span> },
          { key: 'k', label: t('admin.key'), render: (v) => <code className="text-xs">{v.key}</code> },
          { key: 'g', label: t('admin.language'), render: (v) => v.language },
          { key: 'c', label: t('admin.category'), render: (v) => t(`sign.cat.${v.category}`) },
          { key: 'v', label: t('admin.video'), render: (v) => (v.video_url ? '🎬' : '—') },
          { key: 's', label: t('admin.validation'), render: (v) => <ValidationBadge status={v.validation_status} /> },
        ]}
      />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit ? sign(edit) : ''}>
        {edit && (
          <div className="space-y-3">
            <Field label={t('admin.video_url')} hint={t('admin.video_hint')}><input className="input" value={edit.video_url ?? ''} onChange={(e) => setEdit({ ...edit, video_url: e.target.value || null })} /></Field>
            <Field label={t('admin.description')}><textarea className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label={t('admin.validation')}>
              <select className="input" value={edit.validation_status} onChange={(e) => setEdit({ ...edit, validation_status: e.target.value as SignVocabulary['validation_status'] })}>
                {['demo_placeholder', 'pending_validation', 'validated'].map((s) => <option key={s} value={s}>{t(`sign.${s}`)}</option>)}
              </select>
            </Field>
            <p className="text-xs text-slate-500">{t('admin.validation_hint')}</p>
            <button className="btn btn-primary w-full" disabled={busy} onClick={async () => { if (edit.validation_status === 'validated' && !edit.video_url) return alert(t('admin.need_video')); await run(() => backend.update('sign_language_vocabulary', edit.id, { video_url: edit.video_url, description: edit.description, validation_status: edit.validation_status }), t('common.saved')); setEdit(null) }}>{t('common.save')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}
