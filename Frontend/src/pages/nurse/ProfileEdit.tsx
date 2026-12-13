import { useEffect, useState } from 'react'
import { FileUp, Plus, Trash2 } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { ErrorState, Field, Loading, PageHeader, Spinner, useAction } from '../../components/ui'
import { backend } from '../../lib/backend'
import { getServices, useLive } from '../../lib/api'
import { COMM_METHODS, LANGUAGES, NURSE_SKILLS } from '../../lib/a11y'
import type { NurseAvailability } from '../../lib/types'

type Slot = Pick<NurseAvailability, 'weekday' | 'start_time' | 'end_time'> & { id?: string }

export default function NurseProfileEdit() {
  const { t, svc } = useI18n()
  const { userId, nurse, refresh } = useAuth()
  const { busy, run } = useAction()
  const { data, loading, error } = useLive(async () => ({
    services: await getServices(),
    specs: await backend.select('nurse_specialties', { eq: { nurse_id: userId! } }),
    slots: await backend.select('nurse_availability', { eq: { nurse_id: userId! } }),
    docs: await backend.select('nurse_documents', { eq: { nurse_id: userId! } }),
  }), [userId], ['nurse_documents'])

  const [form, setForm] = useState({ bio: '', years: 0, radius: 15, skills: [] as string[], languages: [] as string[], comm: [] as string[], qualifications: '' })
  const [specs, setSpecs] = useState<string[]>([])
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [slots, setSlots] = useState<Slot[]>([])
  useEffect(() => {
    if (!nurse || !data) return
    setForm({ bio: nurse.bio, years: nurse.years_experience, radius: nurse.service_radius_km, skills: nurse.accessibility_skills, languages: nurse.languages, comm: nurse.communication_methods, qualifications: nurse.qualifications.join('\n') })
    setSpecs(data.specs.map((s) => s.service_id))
    setPrices(nurse.prices)
    setSlots(data.slots)
  }, [nurse?.id, data?.specs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorState message={error ?? ''} />
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  const save = () =>
    run(async () => {
      if (!specs.length) throw new Error(t('val.specialties'))
      for (const s of slots) if (s.start_time >= s.end_time) throw new Error(t('pro.slot_invalid'))
      for (const s of specs) {
        const sv = data.services.find((x) => x.id === s)!
        const p = prices[s] ?? sv.avg_price
        if (p < sv.min_price || p > sv.max_price) throw new Error(t('pro.price_bounds', { s: svc(sv), min: sv.min_price, max: sv.max_price }))
      }
      await backend.update('nurses', userId!, {
        bio: form.bio, years_experience: form.years, service_radius_km: form.radius, accessibility_skills: form.skills, languages: form.languages,
        communication_methods: form.comm, sign_language: form.skills.includes('sign_language'),
        qualifications: form.qualifications.split('\n').map((x) => x.trim()).filter(Boolean),
        prices: Object.fromEntries(specs.map((s) => [s, prices[s] ?? data.services.find((x) => x.id === s)!.avg_price])),
      })
      for (const s of data.specs) if (!specs.includes(s.service_id)) await backend.remove('nurse_specialties', s.id)
      for (const s of specs) if (!data.specs.some((x) => x.service_id === s)) await backend.insert('nurse_specialties', { nurse_id: userId!, service_id: s })
      for (const s of data.slots) await backend.remove('nurse_availability', s.id)
      for (const s of slots) await backend.insert('nurse_availability', { nurse_id: userId!, weekday: s.weekday, start_time: s.start_time, end_time: s.end_time })
      await refresh()
    }, t('common.saved'))

  const uploadDoc = (kind: 'id_card' | 'diploma' | 'license' | 'other', f: File) =>
    run(async () => {
      const url = await backend.upload('nurse-documents', `${userId}/${kind}-${Date.now()}-${f.name}`, f)
      await backend.insert('nurse_documents', { nurse_id: userId!, kind, file_name: f.name, file_path: url, status: 'pending' })
    }, t('common.saved'))

  return (
    <div>
      <PageHeader title={t('nurse.edit_pro')} back />
      <div className="space-y-4 px-4 pb-8">
        <section className="card space-y-4 p-5">
          <Field label={t('nurse.bio')}><textarea className="input min-h-28" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('nurse.years')}><input type="number" min={0} max={50} className="input" value={form.years} onChange={(e) => setForm({ ...form, years: +e.target.value })} /></Field>
            <Field label={t('pro.radius')}><input type="number" min={1} max={60} className="input" value={form.radius} onChange={(e) => setForm({ ...form, radius: +e.target.value })} /></Field>
          </div>
          <Field label={t('nurse.qualifications')} hint={t('reg.one_per_line')}><textarea className="input min-h-20" value={form.qualifications} onChange={(e) => setForm({ ...form, qualifications: e.target.value })} /></Field>
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-bold">{t('nurse.services_prices')}</h2>
          {data.services.map((s) => (
            <div key={s.id} className="flex items-center gap-3">
              <label className="flex flex-1 items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="h-5 w-5 accent-brand-600" checked={specs.includes(s.id)} onChange={() => setSpecs(toggle(specs, s.id))} /> {svc(s)}
              </label>
              <input aria-label={`${t('nurse.price')} ${svc(s)}`} type="number" disabled={!specs.includes(s.id)} min={s.min_price} max={s.max_price} className="input !w-24" value={prices[s.id] ?? s.avg_price} onChange={(e) => setPrices({ ...prices, [s.id]: +e.target.value })} />
              <span className="text-xs text-slate-500">TND</span>
            </div>
          ))}
          <p className="text-xs text-slate-500">{t('pro.price_info')}</p>
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-bold">{t('nurse.availability')}</h2>
          {slots.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <select aria-label={t('pro.day')} className="input !w-28" value={s.weekday} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, weekday: +e.target.value } : x)))}>
                {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{t(`day.${d}`)}</option>)}
              </select>
              <input aria-label={t('pro.start')} type="time" className="input" value={s.start_time} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, start_time: e.target.value } : x)))} />
              <input aria-label={t('pro.end')} type="time" className="input" value={s.end_time} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, end_time: e.target.value } : x)))} />
              <button className="btn btn-ghost h-11 w-11 shrink-0 !px-0 text-rose-600" aria-label={t('common.remove')} onClick={() => setSlots(slots.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden /></button>
            </div>
          ))}
          <button className="btn btn-secondary w-full" onClick={() => setSlots([...slots, { weekday: 1, start_time: '08:00', end_time: '17:00' }])}><Plus className="h-4 w-4" aria-hidden /> {t('pro.add_slot')}</button>
        </section>

        <section className="card space-y-4 p-5">
          {[
            { label: t('nurse.a11y_skills'), list: NURSE_SKILLS, key: 'skills' as const, prefix: 'skill' },
            { label: t('nurse.languages'), list: LANGUAGES, key: 'languages' as const, prefix: 'lang' },
            { label: t('nurse.comm_methods'), list: COMM_METHODS, key: 'comm' as const, prefix: 'comm' },
          ].map((g) => (
            <fieldset key={g.key}>
              <legend className="label">{g.label}</legend>
              <div className="flex flex-wrap gap-2">
                {g.list.map((v) => <button key={v} type="button" className="chip" aria-pressed={form[g.key].includes(v)} onClick={() => setForm({ ...form, [g.key]: toggle(form[g.key], v) })}>{t(`${g.prefix}.${v}`)}</button>)}
              </div>
            </fieldset>
          ))}
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-bold">{t('pro.documents')}</h2>
          <ul className="space-y-2 text-sm">
            {data.docs.map((d) => <li key={d.id} className="flex justify-between rounded-xl bg-slate-50 p-2 dark:bg-white/5"><span>{t(`doc.${d.kind}`)} · {d.file_name}</span><span className="font-semibold">{t(`docst.${d.status}`)}</span></li>)}
          </ul>
          <label className="btn btn-outline w-full cursor-pointer"><FileUp className="h-4 w-4" aria-hidden /> {t('pro.add_document')}<input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadDoc('other', e.target.files[0])} /></label>
          <p className="text-xs text-slate-500">{t('pro.docs_private')}</p>
        </section>

        <button className="btn btn-primary w-full py-4" disabled={busy} onClick={save}>{busy && <Spinner />} {t('common.save')}</button>
      </div>
    </div>
  )
}
