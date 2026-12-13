import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Check, FileUp, LocateFixed, Stethoscope, User } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Avatar, Field, PageHeader, Spinner, useToast } from '../../components/ui'
import { A11yModesPicker } from '../../components/A11yModesPicker'
import { backend } from '../../lib/backend'
import { CITIES, getBrowserLocation } from '../../lib/geo'
import { getServices } from '../../lib/api'
import { COMM_METHODS, LANGUAGES, NURSE_SKILLS } from '../../lib/a11y'
import type { Service } from '../../lib/types'
import { homeFor } from '../../lib/routes'

type Role = 'patient' | 'nurse'

export default function Register() {
  const { t, svc } = useI18n()
  const { profile, refresh } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const [step, setStep] = useState(profile ? 2 : 0)
  const [role, setRole] = useState<Role>((profile?.role as Role) ?? 'patient')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [services, setServices] = useState<Service[]>([])
  useEffect(() => {
    getServices().then(setServices)
  }, [])

  const [acc, setAcc] = useState({ full_name: '', phone: '', email: '', password: '', confirm: '' })
  const [pat, setPat] = useState({ address: '', city: 'Tunis', lat: CITIES.Tunis[0], lng: CITIES.Tunis[1], gender: 'unspecified' })
  const [nur, setNur] = useState({
    years_experience: '', bio: '', gender: 'female', city: 'Tunis', lat: CITIES.Tunis[0], lng: CITIES.Tunis[1],
    specialties: [] as string[], qualifications: '', languages: ['ar', 'fr'] as string[], accessibility_skills: [] as string[],
    communication_methods: ['oral', 'text'] as string[],
  })
  const [avatar, setAvatar] = useState<File | null>(null)
  const [docs, setDocs] = useState<{ kind: string; file: File }[]>([])
  const [modes, setModes] = useState<string[]>([])
  const [share, setShare] = useState(true)
  const [notes, setNotes] = useState('')
  const [consent, setConsent] = useState(false)

  const steps = role === 'patient' ? [t('reg.step_role'), t('reg.step_account'), t('reg.step_details'), t('reg.step_a11y')] : [t('reg.step_role'), t('reg.step_account'), t('reg.step_pro'), t('reg.step_docs')]

  const validateAccount = () => {
    const e: Record<string, string> = {}
    if (acc.full_name.trim().length < 3) e.full_name = t('val.name')
    if (!/^\+?[\d\s]{8,15}$/.test(acc.phone.trim())) e.phone = t('val.phone')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(acc.email.trim())) e.email = t('val.email')
    if (acc.password.length < 8) e.password = t('val.password')
    if (acc.password !== acc.confirm) e.confirm = t('val.confirm')
    setErrors(e)
    return !Object.keys(e).length
  }
  const validateDetails = () => {
    const e: Record<string, string> = {}
    if (role === 'patient' && pat.address.trim().length < 5) e.address = t('val.address')
    if (role === 'nurse') {
      if (!(Number(nur.years_experience) >= 0 && nur.years_experience !== '')) e.years = t('val.required')
      if (!nur.specialties.length) e.specialties = t('val.specialties')
      if (nur.qualifications.trim().length < 3) e.qualifications = t('val.required')
    }
    setErrors(e)
    return !Object.keys(e).length
  }

  const locate = async (target: 'patient' | 'nurse') => {
    const pos = await getBrowserLocation()
    if (!pos) return toast('error', t('geo.denied'))
    if (target === 'patient') setPat({ ...pat, lat: pos[0], lng: pos[1] })
    else setNur({ ...nur, lat: pos[0], lng: pos[1] })
    toast('success', t('geo.ok'))
  }

  const submit = async () => {
    if (role === 'nurse' && docs.length < 2) return setErrors({ docs: t('val.docs') })
    if (!consent) return setErrors({ consent: t('val.consent') })
    setBusy(true)
    try {
      if (!profile) await backend.signUp(acc.email.trim(), acc.password, { role, full_name: acc.full_name.trim(), phone: acc.phone.trim() })
      const uid = (await backend.currentUserId())!
      const avatar_url = avatar ? await backend.upload('avatars', `${uid}/avatar-${Date.now()}`, avatar) : null
      const documents = []
      for (const d of docs) {
        const url = await backend.upload('nurse-documents', `${uid}/${d.kind}-${Date.now()}-${d.file.name}`, d.file)
        documents.push({ kind: d.kind, file_name: d.file.name, file_path: url })
      }
      const payload =
        role === 'patient'
          ? { ...pat, accessibility_modes: modes, share_with_nurse: share, accessibility_notes: notes, preferred_communication: modes.includes('sign_language') ? 'sign_language' : modes.includes('pictograms') ? 'pictograms' : 'text', avatar_url }
          : { ...nur, years_experience: Number(nur.years_experience), qualifications: nur.qualifications.split('\n').map((s) => s.trim()).filter(Boolean), sign_language: nur.accessibility_skills.includes('sign_language'), documents, avatar_url }
      await backend.rpc('complete_registration', { payload })
      await refresh()
      toast('success', role === 'nurse' ? t('reg.nurse_pending') : t('reg.welcome'))
      nav(homeFor(role), { replace: true })
    } catch (e) {
      toast('error', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const next = () => {
    if (step === 1 && !validateAccount()) return
    if (step === 2 && !validateDetails()) return
    setStep(step + 1)
    window.scrollTo(0, 0)
  }

  const toggleIn = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  return (
    <main id="main" className="mx-auto min-h-dvh max-w-md pb-10">
      <PageHeader title={t('auth.create_account')} back={step === 0 || (profile && step === 2) ? '/' : undefined} />
      <ol className="flex gap-2 px-4" aria-label={t('reg.progress')}>
        {steps.map((s, i) => (
          <li key={s} className="flex-1" aria-current={i === step ? 'step' : undefined}>
            <div className={`h-1.5 rounded-full ${i <= step ? 'bg-brand-600' : 'bg-slate-300 dark:bg-white/10'}`} />
            <span className={`mt-1 block text-[11px] font-semibold ${i === step ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500'}`}>{s}</span>
          </li>
        ))}
      </ol>

      <div className="space-y-4 px-4 pt-5">
        {step === 0 && (
          <fieldset className="space-y-3">
            <legend className="mb-2 text-lg font-bold">{t('reg.who_are_you')}</legend>
            {(['patient', 'nurse'] as Role[]).map((r) => (
              <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)} className={`card flex w-full items-center gap-4 p-5 text-start transition ${role === r ? 'ring-2 ring-brand-600' : ''}`}>
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
                  {r === 'patient' ? <User className="h-7 w-7" aria-hidden /> : <Stethoscope className="h-7 w-7" aria-hidden />}
                </span>
                <span className="flex-1">
                  <span className="block text-lg font-bold">{t(`reg.role_${r}`)}</span>
                  <span className="text-sm text-slate-500">{t(`reg.role_${r}_desc`)}</span>
                </span>
                {role === r && <Check className="h-6 w-6 text-brand-600" aria-hidden />}
              </button>
            ))}
            <p className="text-xs text-slate-500">{t('reg.admin_note')}</p>
          </fieldset>
        )}

        {step === 1 && (
          <div className="card space-y-4 p-5">
            <Field label={t('auth.full_name')} error={errors.full_name}>
              <input className="input" autoComplete="name" value={acc.full_name} onChange={(e) => setAcc({ ...acc, full_name: e.target.value })} />
            </Field>
            <Field label={t('auth.phone')} error={errors.phone}>
              <input className="input" type="tel" autoComplete="tel" placeholder="+216 20 123 456" value={acc.phone} onChange={(e) => setAcc({ ...acc, phone: e.target.value })} />
            </Field>
            <Field label={t('auth.email')} error={errors.email}>
              <input className="input" type="email" autoComplete="email" value={acc.email} onChange={(e) => setAcc({ ...acc, email: e.target.value })} />
            </Field>
            <Field label={t('auth.password')} error={errors.password} hint={t('val.password')}>
              <input className="input" type="password" autoComplete="new-password" value={acc.password} onChange={(e) => setAcc({ ...acc, password: e.target.value })} />
            </Field>
            <Field label={t('auth.confirm_password')} error={errors.confirm}>
              <input className="input" type="password" autoComplete="new-password" value={acc.confirm} onChange={(e) => setAcc({ ...acc, confirm: e.target.value })} />
            </Field>
          </div>
        )}

        {step === 2 && role === 'patient' && (
          <div className="card space-y-4 p-5">
            <AvatarPicker file={avatar} onChange={setAvatar} name={acc.full_name || profile?.full_name || ''} />
            <Field label={t('book.address')} error={errors.address}>
              <input className="input" autoComplete="street-address" value={pat.address} onChange={(e) => setPat({ ...pat, address: e.target.value })} />
            </Field>
            <Field label={t('common.city')}>
              <select className="input" value={pat.city} onChange={(e) => setPat({ ...pat, city: e.target.value, lat: CITIES[e.target.value][0], lng: CITIES[e.target.value][1] })}>
                {Object.keys(CITIES).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <button type="button" className="btn btn-secondary w-full" onClick={() => locate('patient')}>
              <LocateFixed className="h-5 w-5" aria-hidden /> {t('geo.use_mine')}
            </button>
            <p className="text-xs text-slate-500">
              GPS: {pat.lat.toFixed(4)}, {pat.lng.toFixed(4)}
            </p>
          </div>
        )}

        {step === 2 && role === 'nurse' && (
          <div className="card space-y-4 p-5">
            <AvatarPicker file={avatar} onChange={setAvatar} name={acc.full_name || profile?.full_name || ''} />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('nurse.years')} error={errors.years}>
                <input className="input" type="number" min={0} max={50} value={nur.years_experience} onChange={(e) => setNur({ ...nur, years_experience: e.target.value })} />
              </Field>
              <Field label={t('common.gender')}>
                <select className="input" value={nur.gender} onChange={(e) => setNur({ ...nur, gender: e.target.value })}>
                  <option value="female">{t('gender.female')}</option>
                  <option value="male">{t('gender.male')}</option>
                </select>
              </Field>
            </div>
            <Field label={t('nurse.bio')}>
              <textarea className="input min-h-24" value={nur.bio} onChange={(e) => setNur({ ...nur, bio: e.target.value })} />
            </Field>
            <fieldset>
              <legend className="label">{t('nurse.specialties')}</legend>
              <div className="flex flex-wrap gap-2">
                {services.map((s) => (
                  <button type="button" key={s.id} aria-pressed={nur.specialties.includes(s.id)} className="chip" onClick={() => setNur({ ...nur, specialties: toggleIn(nur.specialties, s.id) })}>
                    {svc(s)}
                  </button>
                ))}
              </div>
              {errors.specialties && <p role="alert" className="mt-1 text-sm text-rose-600">{errors.specialties}</p>}
            </fieldset>
            <Field label={t('nurse.qualifications')} error={errors.qualifications} hint={t('reg.one_per_line')}>
              <textarea className="input min-h-20" value={nur.qualifications} onChange={(e) => setNur({ ...nur, qualifications: e.target.value })} />
            </Field>
            <fieldset>
              <legend className="label">{t('nurse.languages')}</legend>
              <div className="flex flex-wrap gap-2">
                {LANGUAGES.map((l) => (
                  <button type="button" key={l} aria-pressed={nur.languages.includes(l)} className="chip" onClick={() => setNur({ ...nur, languages: toggleIn(nur.languages, l) })}>
                    {t(`lang.${l}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">{t('nurse.a11y_skills')}</legend>
              <div className="flex flex-wrap gap-2">
                {NURSE_SKILLS.map((s) => (
                  <button type="button" key={s} aria-pressed={nur.accessibility_skills.includes(s)} className="chip" onClick={() => setNur({ ...nur, accessibility_skills: toggleIn(nur.accessibility_skills, s) })}>
                    {t(`skill.${s}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">{t('nurse.comm_methods')}</legend>
              <div className="flex flex-wrap gap-2">
                {COMM_METHODS.map((s) => (
                  <button type="button" key={s} aria-pressed={nur.communication_methods.includes(s)} className="chip" onClick={() => setNur({ ...nur, communication_methods: toggleIn(nur.communication_methods, s) })}>
                    {t(`comm.${s}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            <Field label={t('common.city')}>
              <select className="input" value={nur.city} onChange={(e) => setNur({ ...nur, city: e.target.value, lat: CITIES[e.target.value][0], lng: CITIES[e.target.value][1] })}>
                {Object.keys(CITIES).map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <button type="button" className="btn btn-secondary w-full" onClick={() => locate('nurse')}>
              <LocateFixed className="h-5 w-5" aria-hidden /> {t('geo.use_mine')}
            </button>
          </div>
        )}

        {step === 3 && role === 'patient' && (
          <>
            <A11yModesPicker value={modes} onChange={setModes} />
            <div className="card space-y-3 p-5">
              <Field label={t('a11y.notes')} hint={t('a11y.notes_hint')}>
                <textarea className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={share} onChange={(e) => setShare(e.target.checked)} />
                <span className="text-sm">{t('a11y.share_consent')}</span>
              </label>
            </div>
          </>
        )}

        {step === 3 && role === 'nurse' && (
          <div className="card space-y-4 p-5">
            <p className="text-sm text-slate-500">{t('reg.docs_intro')}</p>
            {(['id_card', 'diploma', 'license'] as const).map((k) => {
              const d = docs.find((x) => x.kind === k)
              return (
                <label key={k} className="flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 p-4 hover:border-brand-500 dark:border-white/10">
                  <FileUp className="h-6 w-6 text-brand-600" aria-hidden />
                  <span className="flex-1">
                    <span className="block font-semibold">{t(`doc.${k}`)}</span>
                    <span className="block text-xs text-slate-500">{d ? d.file.name : t('reg.pick_file')}</span>
                  </span>
                  {d && <Check className="h-5 w-5 text-brand-600" aria-hidden />}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) setDocs([...docs.filter((x) => x.kind !== k), { kind: k, file: f }])
                    }}
                  />
                </label>
              )
            })}
            {errors.docs && <p role="alert" className="text-sm text-rose-600">{errors.docs}</p>}
            <p className="rounded-2xl bg-brand-50 p-3 text-sm text-brand-800 dark:bg-brand-900/30 dark:text-brand-200">{t('reg.verification_info')}</p>
          </div>
        )}

        {step === 3 && (
          <label className="flex items-start gap-3 px-1">
            <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span className="text-sm">{t('reg.consent')}</span>
          </label>
        )}
        {errors.consent && <p role="alert" className="px-1 text-sm text-rose-600">{errors.consent}</p>}

        <div className="flex gap-3 pt-2">
          {step > (profile ? 2 : 0) && (
            <button type="button" className="btn btn-outline flex-1 py-3.5" onClick={() => setStep(step - 1)}>
              {t('common.previous')}
            </button>
          )}
          {step < 3 ? (
            <button type="button" className="btn btn-primary flex-1 py-3.5" onClick={next}>
              {t('common.next')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary flex-1 py-3.5" onClick={submit} disabled={busy}>
              {busy && <Spinner />} {t('reg.finish')}
            </button>
          )}
        </div>
      </div>
    </main>
  )
}

function AvatarPicker({ file, onChange, name }: { file: File | null; onChange: (f: File | null) => void; name: string }) {
  const { t } = useI18n()
  const url = file ? URL.createObjectURL(file) : null
  return (
    <label className="flex cursor-pointer items-center gap-4">
      <Avatar profile={{ full_name: name || '?', avatar_url: url }} size={72} />
      <span className="btn btn-secondary">
        <Camera className="h-5 w-5" aria-hidden /> {t('reg.profile_picture')}
      </span>
      <input type="file" accept="image/*" className="sr-only" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </label>
  )
}
