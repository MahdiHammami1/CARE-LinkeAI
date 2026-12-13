import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { DynIcon, ErrorState, Field, Loading, Modal, Spinner, Toggle, useAction } from '../../components/ui'
import { AdminHeader, DataTable } from '../../components/admin'
import { getServices, getSettings, useLive } from '../../lib/api'
import { backend } from '../../lib/backend'
import { formatTND } from '../../lib/pricing'
import type { AppSettings, Service } from '../../lib/types'

const EMPTY: Service = { id: '', slug: '', name_fr: '', name_en: '', name_ar: '', icon: 'Plus', avg_price: 30, min_price: 15, max_price: 80, duration_min: 45, requires_prescription: false, active: true, sort_order: 99 }

export default function AdminServices() {
  const { t, svc, lang } = useI18n()
  const { busy, run } = useAction()
  const [edit, setEdit] = useState<Service | null>(null)
  const { data, loading, error, reload } = useLive(async () => ({ services: await getServices(true), settings: await getSettings() }), [], ['services', 'app_settings'])
  const [params, setParams] = useState<AppSettings | null>(null)
  useEffect(() => {
    if (data) setParams(data.settings)
  }, [data?.settings]) // eslint-disable-line react-hooks/exhaustive-deps
  if (loading && !data) return <Loading />
  if (error || !data || !params) return <ErrorState message={error ?? ''} onRetry={reload} />

  const saveService = () =>
    run(async () => {
      const s = { ...edit! }
      if (!s.name_fr.trim() || !s.name_en.trim() || !s.name_ar.trim()) throw new Error(t('val.required'))
      if (!s.id) s.id = s.slug = s.name_en.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `svc_${Date.now()}`
      await backend.rpc('admin_upsert_service', { service: s })
      setEdit(null)
    }, t('common.saved'))

  const saveParams = () =>
    run(async () => {
      const { commission_rate, travel_fee_per_km, free_travel_km, offer_expiry_minutes, min_offer_ratio, max_offer_ratio } = params
      if (min_offer_ratio <= 0 || min_offer_ratio >= 1 || max_offer_ratio <= 1) throw new Error(t('admin.ratio_invalid'))
      await backend.rpc('admin_update_settings', { patch: { commission_rate, travel_fee_per_km, free_travel_km, offer_expiry_minutes, min_offer_ratio, max_offer_ratio } })
    }, t('common.saved'))

  const num = (k: keyof AppSettings, step = 1) => (
    <input type="number" step={step} className="input" value={params[k] as number} onChange={(e) => setParams({ ...params, [k]: +e.target.value })} />
  )

  return (
    <div className="space-y-6">
      <AdminHeader title={t('admin.services')} sub={t('admin.services_sub')} actions={<button className="btn btn-primary" onClick={() => setEdit({ ...EMPTY })}><Plus className="h-4 w-4" aria-hidden /> {t('admin.add_service')}</button>} />
      <DataTable
        rows={data.services}
        rowKey={(s) => s.id}
        onRow={(s) => setEdit({ ...s })}
        cols={[
          { key: 'n', label: t('admin.service'), render: (s) => <span className="flex items-center gap-2 font-semibold"><DynIcon name={s.icon} className="h-5 w-5 text-brand-600" /> {svc(s)}</span> },
          { key: 'a', label: t('admin.avg_price'), render: (s) => <span className="font-bold">{formatTND(s.avg_price, lang)}</span> },
          { key: 'r', label: t('admin.range'), render: (s) => `${s.min_price} – ${s.max_price} TND` },
          { key: 'd', label: t('admin.duration'), render: (s) => `${s.duration_min} min` },
          { key: 'p', label: t('admin.prescription'), render: (s) => (s.requires_prescription ? t('common.yes') : t('common.no')) },
          { key: 's', label: t('admin.status'), render: (s) => <span className={`badge ${s.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>{s.active ? t('admin.active') : t('admin.inactive')}</span> },
        ]}
      />

      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-bold">{t('admin.pricing_params')}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t('admin.commission')} hint="0.10 = 10%">{num('commission_rate', 0.01)}</Field>
          <Field label={t('admin.travel_fee')}>{num('travel_fee_per_km', 0.1)}</Field>
          <Field label={t('admin.free_km')}>{num('free_travel_km')}</Field>
          <Field label={t('admin.offer_expiry')}>{num('offer_expiry_minutes')}</Field>
          <Field label={t('admin.min_ratio')} hint="0.7 = −30%">{num('min_offer_ratio', 0.05)}</Field>
          <Field label={t('admin.max_ratio')} hint="2 = ×2">{num('max_offer_ratio', 0.1)}</Field>
        </div>
        <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-900 dark:bg-brand-900/30 dark:text-brand-100">{t('admin.no_surge')}</p>
        <button className="btn btn-primary" disabled={busy} onClick={saveParams}>{busy && <Spinner />} {t('common.save')}</button>
      </section>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? t('common.edit') : t('admin.add_service')}>
        {edit && (
          <div className="space-y-3">
            <Field label="Nom (FR)"><input className="input" value={edit.name_fr} onChange={(e) => setEdit({ ...edit, name_fr: e.target.value })} /></Field>
            <Field label="Name (EN)"><input className="input" value={edit.name_en} onChange={(e) => setEdit({ ...edit, name_en: e.target.value })} /></Field>
            <Field label="الاسم (AR)"><input dir="rtl" className="input" value={edit.name_ar} onChange={(e) => setEdit({ ...edit, name_ar: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label={t('admin.min')}><input type="number" className="input" value={edit.min_price} onChange={(e) => setEdit({ ...edit, min_price: +e.target.value })} /></Field>
              <Field label={t('admin.avg_price')}><input type="number" className="input" value={edit.avg_price} onChange={(e) => setEdit({ ...edit, avg_price: +e.target.value })} /></Field>
              <Field label={t('admin.max')}><input type="number" className="input" value={edit.max_price} onChange={(e) => setEdit({ ...edit, max_price: +e.target.value })} /></Field>
            </div>
            <Field label={t('admin.duration')}><input type="number" className="input" value={edit.duration_min} onChange={(e) => setEdit({ ...edit, duration_min: +e.target.value })} /></Field>
            <Toggle checked={edit.requires_prescription} onChange={(b) => setEdit({ ...edit, requires_prescription: b })} label={t('admin.prescription')} />
            <Toggle checked={edit.active} onChange={(b) => setEdit({ ...edit, active: b })} label={t('admin.active')} />
            <button className="btn btn-primary w-full" disabled={busy} onClick={saveService}>{busy && <Spinner />} {t('common.save')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}
