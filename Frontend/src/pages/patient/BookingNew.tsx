import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, FileText, LocateFixed, Minus, Paperclip, Plus, Send, Siren, X, Zap, CalendarClock } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { usePrefs } from '../../context/Prefs'
import { Avatar, DynIcon, ErrorState, Field, Loading, PageHeader, Spinner, useAction } from '../../components/ui'
import { MapView } from '../../components/MapView'
import { usePatientMatching } from '../../lib/usePatientMatching'
import { backend } from '../../lib/backend'
import { estimateBooking, formatTND } from '../../lib/pricing'
import { distanceKm, getBrowserLocation } from '../../lib/geo'
import { ALL_MODES, COMM_METHODS } from '../../lib/a11y'
import type { Attachment, Booking } from '../../lib/types'

export default function BookingNew() {
  const { nurseId } = useParams()
  const { t, svc, lang } = useI18n()
  const { patient } = useAuth()
  const { modes, prefs } = usePrefs()
  const nav = useNavigate()
  const { busy, run } = useAction()
  const { data, loading, error } = usePatientMatching()
  const n = data?.nurses.find((x) => x.nurse.id === nurseId)
  const stepByStep = modes.includes('step_by_step') || modes.includes('simplified_ui') || modes.includes('clear_instructions')

  const [step, setStep] = useState(0)
  const [serviceIds, setServiceIds] = useState<string[]>([])
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [address, setAddress] = useState(patient?.address ?? '')
  const [pos, setPos] = useState<[number, number]>([patient?.lat ?? 36.8, patient?.lng ?? 10.18])
  const [immediate, setImmediate] = useState(true)
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 3 * 3600000)
    d.setMinutes(0, 0, 0)
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  })
  const [requirements, setRequirements] = useState<string[]>(modes)
  const [comm, setComm] = useState(prefs?.preferred_communication ?? 'text')
  const [instructions, setInstructions] = useState(prefs?.share_with_nurse ? prefs.notes : '')
  const [locationConsent, setLocationConsent] = useState(true)
  const [price, setPrice] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (n && !serviceIds.length && n.specialties[0]) setServiceIds([n.specialties[0]])
  }, [n]) // eslint-disable-line react-hooks/exhaustive-deps

  // several cares can be requested in the same visit (prices add up, travel fee counted once)
  const selected = useMemo(() => (data ? serviceIds.map((id) => data.services.find((s) => s.id === id)).filter((s) => !!s) : []), [data, serviceIds])
  const needsPrescription = selected.some((s) => s.requires_prescription)
  const toggleService = (id: string) => setServiceIds(serviceIds.includes(id) ? serviceIds.filter((x) => x !== id) : [...serviceIds, id])
  const est = useMemo(() => (selected.length && n && data ? estimateBooking(selected, n.nurse, distanceKm(pos[0], pos[1], n.nurse.base_lat, n.nurse.base_lng), data.settings) : null), [selected, n, data, pos])
  useEffect(() => {
    if (est) setPrice(est.total)
  }, [est?.total]) // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <Loading />
  if (error) return <ErrorState message={error} />
  if (!n) return <ErrorState message={t('nurse.not_found')} />
  if (n.nurse.verification_status !== 'verified') return <ErrorState message={t('book.nurse_not_verified')} />

  const steps = [t('book.step_service'), t('book.step_needs'), t('book.step_where'), t('book.step_a11y'), t('book.step_price')]
  const stepOfError: Record<string, number> = { service: 0, description: 1, files: 1, address: 2, when: 2, price: 4 }
  // validates one or several steps at once; errors of all given steps are kept together
  const validate = (only: number | number[]) => {
    const list = Array.isArray(only) ? only : [only]
    const e: Record<string, string> = {}
    for (const s of list) check(s, e)
    setErrors(e)
    return !Object.keys(e).length
  }
  const check = (s: number, e: Record<string, string>) => {
    if (s === 0 && !serviceIds.length) e.service = t('val.required')
    if (s === 1 && description.trim().length < 10) e.description = t('val.description')
    if (s === 1 && needsPrescription && files.length === 0) e.files = t('book.prescription_needed')
    if (s === 2 && address.trim().length < 5) e.address = t('val.address')
    if (s === 2 && !immediate && new Date(when).getTime() < Date.now()) e.when = t('val.future')
    if (s === 4 && est && (price < est.min || price > est.max)) e.price = t('book.price_range', { min: est.min, max: est.max })
  }
  // the send button sits at the bottom of a long form: when something is missing, bring the first error into view
  const submit = () => {
    const e: Record<string, string> = {}
    for (const s of [0, 1, 2, 4]) check(s, e)
    setErrors(e)
    const keys = Object.keys(e)
    if (!keys.length) return send()
    if (stepByStep) setStep(Math.min(...keys.map((k) => stepOfError[k] ?? 0)))
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('[data-booking-form] [role=alert], [data-booking-form] [aria-invalid=true]')
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      const box = el?.closest('label') ?? el?.closest('section')
      box?.querySelector<HTMLElement>('input, textarea, select, button')?.focus({ preventScroll: true })
    })
  }
  const next = () => {
    if (!validate(step)) return
    setStep(step + 1)
    window.scrollTo(0, 0)
  }

  const send = () =>
    run(async () => {
      if (!validate(4)) return
      const attachments: Attachment[] = []
      for (const f of files) attachments.push({ name: f.name, type: f.type, size: f.size, url: await backend.upload('booking-attachments', `${Date.now()}-${f.name}`, f) })
      const b = await backend.rpc<Booking>('create_booking', {
        nurse_id: n.nurse.id, service_id: serviceIds[0], service_ids: serviceIds, description, address, lat: pos[0], lng: pos[1],
        is_immediate: immediate, scheduled_at: immediate ? null : new Date(when).toISOString(),
        accessibility_requirements: requirements, communication_method: comm, instructions, attachments,
        proposed_price: price, location_consent: locationConsent, assisted: false,
      })
      nav(`/patient/bookings/${b.id}`, { replace: true })
    }, t('book.sent'))

  const locate = async () => {
    const p = await getBrowserLocation()
    if (p) setPos(p)
  }
  const toggleReq = (m: string) => setRequirements(requirements.includes(m) ? requirements.filter((x) => x !== m) : [...requirements, m])

  const show = (s: number) => !stepByStep || step === s

  return (
    <div>
      <PageHeader title={t('book.title')} back subtitle={n.profile.full_name} />
      {stepByStep && (
        <ol className="flex gap-1.5 px-4 pb-2" aria-label={t('reg.progress')}>
          {steps.map((s, i) => (
            <li key={s} className="flex-1" aria-current={i === step ? 'step' : undefined}>
              <div className={`h-1.5 rounded-full ${i <= step ? 'bg-brand-600' : 'bg-slate-300 dark:bg-white/10'}`} />
              <span className="sr-only">{s}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="space-y-4 px-4" data-booking-form>
        {stepByStep && <p className="rounded-2xl bg-brand-50 p-3 text-sm font-medium text-brand-900 dark:bg-brand-900/30 dark:text-brand-100">{t('book.step_x', { n: step + 1, total: steps.length })} — {steps[step]}. {t(`book.help_${step}`)}</p>}

        {show(0) && (
          <section className="card p-5">
            <h2 className="mb-3 font-bold">1. {t('book.step_service')}</h2>
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 dark:bg-white/5">
              <Avatar profile={n.profile} size={44} />
              <div>
                <p className="font-semibold">{n.profile.full_name}</p>
                <p className="text-xs text-slate-500">~{n.etaMin} min · {n.distanceKm?.toFixed(1)} km</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-slate-500">{t('book.multi_service_hint')}</p>
            <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label={t('book.step_service')}>
              {n.specialties.map((s) => {
                const sv = data!.services.find((x) => x.id === s)
                return (
                  <button key={s} role="checkbox" aria-checked={serviceIds.includes(s)} onClick={() => toggleService(s)} className={`flex items-center gap-2 rounded-2xl border-2 p-3 text-start text-sm font-semibold ${serviceIds.includes(s) ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-200 dark:border-white/10'}`}>
                    {serviceIds.includes(s) ? <Check className="h-5 w-5 shrink-0 text-brand-600" aria-hidden /> : <DynIcon name={sv?.icon ?? 'Plus'} className="h-5 w-5 shrink-0 text-brand-600" />}
                    {svc(sv)}
                  </button>
                )
              })}
            </div>
            {errors.service && <p role="alert" className="mt-2 text-sm text-rose-600">{errors.service}</p>}
            {needsPrescription && <p className="mt-3 flex items-center gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100"><FileText className="h-4 w-4 shrink-0" aria-hidden /> {t('book.requires_prescription')}</p>}
          </section>
        )}

        {show(1) && (
          <section className="card space-y-4 p-5">
            <h2 className="font-bold">2. {t('book.step_needs')}</h2>
            <Field label={t('book.description')} error={errors.description} hint={t('book.description_hint')}>
              <textarea className="input min-h-28" value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div>
              <label className="btn btn-outline w-full cursor-pointer">
                <Paperclip className="h-4 w-4" aria-hidden /> {t('book.attach')}
                <input type="file" multiple accept="image/*,application/pdf" capture="environment" className="sr-only" onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])])} />
              </label>
              {files.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {files.map((f, i) => (
                    <li key={i} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-white/5">
                      <FileText className="h-4 w-4" aria-hidden /> <span className="flex-1 truncate">{f.name}</span>
                      <button aria-label={t('common.remove')} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="h-4 w-4" aria-hidden /></button>
                    </li>
                  ))}
                </ul>
              )}
              {errors.files && <p role="alert" className="mt-2 text-sm text-rose-600">{errors.files}</p>}
              <p className="mt-2 text-xs text-slate-500">{t('book.private_docs')}</p>
            </div>
          </section>
        )}

        {show(2) && (
          <section className="card space-y-4 p-5">
            <h2 className="font-bold">3. {t('book.step_where')}</h2>
            <Field label={t('book.address')} error={errors.address}>
              <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
            </Field>
            <MapView label={t('book.gps')} height={170} markers={[{ id: 'p', pos, kind: 'patient' }]} />
            <button className="btn btn-secondary w-full" onClick={locate}><LocateFixed className="h-4 w-4" aria-hidden /> {t('geo.use_mine')}</button>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('book.when')}>
              <button role="radio" aria-checked={immediate} onClick={() => setImmediate(true)} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-3 font-semibold ${immediate ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-200 dark:border-white/10'}`}>
                <Zap className="h-5 w-5 text-brand-600" aria-hidden /> {t('book.immediate')}
              </button>
              <button role="radio" aria-checked={!immediate} onClick={() => setImmediate(false)} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-3 font-semibold ${!immediate ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-200 dark:border-white/10'}`}>
                <CalendarClock className="h-5 w-5 text-brand-600" aria-hidden /> {t('book.scheduled')}
              </button>
            </div>
            {!immediate && (
              <Field label={t('book.datetime')} error={errors.when}>
                <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} />
              </Field>
            )}
            <p className="flex gap-2 rounded-2xl bg-rose-50 p-3 text-xs text-rose-900 dark:bg-rose-900/20 dark:text-rose-100"><Siren className="h-4 w-4 shrink-0" aria-hidden /> {t('safety.not_emergency')}</p>
          </section>
        )}

        {show(3) && (
          <section className="card space-y-4 p-5">
            <h2 className="font-bold">4. {t('book.step_a11y')}</h2>
            <p className="text-sm text-slate-500">{t('book.a11y_hint')}</p>
            <div className="flex flex-wrap gap-2">
              {[...new Set([...modes, ...ALL_MODES.filter((m) => ['sign_language', 'text_comm', 'pictograms', 'visual_preparation', 'large_buttons', 'tts'].includes(m))])].map((m) => (
                <button key={m} className="chip" aria-pressed={requirements.includes(m)} onClick={() => toggleReq(m)}>
                  {requirements.includes(m) && <Check className="h-4 w-4" aria-hidden />} {t(`mode.${m}`)}
                </button>
              ))}
            </div>
            <Field label={t('book.comm_method')}>
              <select className="input" value={comm} onChange={(e) => setComm(e.target.value)}>
                {COMM_METHODS.map((c) => <option key={c} value={c}>{t(`comm.${c}`)}{n.nurse.communication_methods.includes(c) ? ' ✓' : ''}</option>)}
              </select>
            </Field>
            <Field label={t('book.instructions')} hint={t('book.instructions_hint')}>
              <textarea className="input min-h-20" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            </Field>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={locationConsent} onChange={(e) => setLocationConsent(e.target.checked)} />
              <span className="text-sm">{t('book.location_consent')}</span>
            </label>
            <p className="text-xs text-slate-500">{t('book.no_surcharge')}</p>
          </section>
        )}

        {show(4) && est && (
          <section className="card space-y-4 p-5">
            <h2 className="font-bold">5. {t('book.step_price')}</h2>
            <div className="rounded-2xl bg-slate-50 p-4 text-sm dark:bg-white/5">
              {selected.length > 1 && selected.map((s) => (
                <div key={s.id} className="flex justify-between text-slate-500"><span>{svc(s)}</span><span>{formatTND(n.nurse.prices?.[s.id] ?? s.avg_price, lang)}</span></div>
              ))}
              <div className="flex justify-between"><span>{t('book.base_price')}</span><span>{formatTND(est.base, lang)}</span></div>
              <div className="flex justify-between"><span>{t('book.travel_fee')}</span><span>{formatTND(est.travel, lang)}</span></div>
              <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 font-bold dark:border-white/10"><span>{t('book.avg_estimate')}</span><span>{formatTND(est.total, lang)}</span></div>
            </div>
            <div>
              <p className="label text-center">{t('book.your_offer')}</p>
              <div className="flex items-center justify-center gap-4">
                <button className="btn btn-outline h-14 w-14 !rounded-full !px-0" aria-label={t('book.decrease')} onClick={() => setPrice(Math.max(est.min, price - 1))} disabled={price <= est.min}><Minus className="h-6 w-6" aria-hidden /></button>
                <label className="sr-only" htmlFor="price">{t('book.your_offer')}</label>
                <input id="price" type="number" inputMode="numeric" min={est.min} max={est.max} value={price} onChange={(e) => setPrice(Math.round(+e.target.value))} className="w-28 bg-transparent text-center text-4xl font-extrabold text-brand-700 outline-none dark:text-brand-300" />
                <button className="btn btn-outline h-14 w-14 !rounded-full !px-0" aria-label={t('book.increase')} onClick={() => setPrice(Math.min(est.max, price + 1))} disabled={price >= est.max}><Plus className="h-6 w-6" aria-hidden /></button>
              </div>
              <p className="text-center text-sm font-semibold">TND</p>
              <div className="mt-3 flex justify-center gap-2">
                {[0, 2, 5, 10].map((d) => <button key={d} className="chip" aria-pressed={price === est.total + d} onClick={() => setPrice(est.total + d)}>{d ? `+${d}` : t('book.avg')}</button>)}
              </div>
              <p className="mt-2 text-center text-xs text-slate-500">{t('book.price_range', { min: est.min, max: est.max })}</p>
              {errors.price && <p role="alert" className="mt-1 text-center text-sm text-rose-600">{errors.price}</p>}
            </div>
            <div className="flex items-center justify-between rounded-2xl bg-brand-600 p-4 text-white">
              <span className="font-semibold">{t('book.total')}</span>
              <span className="text-2xl font-extrabold">{formatTND(price, lang)}</span>
            </div>
            <p className="text-xs text-slate-500">{t('book.negotiation_info')}</p>
          </section>
        )}

        <div className="flex gap-3 pb-6">
          {stepByStep && step > 0 && <button className="btn btn-outline flex-1 py-3.5" onClick={() => setStep(step - 1)}>{t('common.previous')}</button>}
          {stepByStep && step < 4 ? (
            <button className="btn btn-primary flex-1 py-3.5" onClick={next}>{t('common.next')}</button>
          ) : (
            <button className="btn btn-primary flex-1 py-4 text-base" onClick={submit} disabled={busy}>
              {busy ? <Spinner /> : <Send className="h-5 w-5 rtl:-scale-x-100" aria-hidden />} {t('book.send', { price: formatTND(price, lang) })}
            </button>
          )}
        </div>
        {Object.keys(errors).length > 0 && (
          <ul className="-mt-3 space-y-1 pb-6 text-sm font-medium text-rose-600">
            {Object.values(errors).map((m) => <li key={m}>• {m}</li>)}
          </ul>
        )}
      </div>
    </div>
  )
}
