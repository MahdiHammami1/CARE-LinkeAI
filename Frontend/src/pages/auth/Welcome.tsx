import { Link } from 'react-router-dom'
import { Accessibility, Ear, HandCoins, MapPin, ShieldAlert, Siren } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { usePrefs } from '../../context/Prefs'
import { Logo } from '../../components/layout'
import type { Lang } from '../../lib/types'

export default function Welcome() {
  const { t, lang, setLang } = useI18n()
  const { setPanelOpen } = usePrefs()
  const features = [
    { icon: MapPin, title: t('welcome.f1'), text: t('welcome.f1_text') },
    { icon: HandCoins, title: t('welcome.f2'), text: t('welcome.f2_text') },
    { icon: Ear, title: t('welcome.f3'), text: t('welcome.f3_text') },
  ]
  return (
    <main id="main" className="min-h-dvh bg-gradient-to-b from-navy-900 via-navy-800 to-brand-900 text-white">
      <div className="mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-8 pt-[max(env(safe-area-inset-top),1.5rem)]">
        <div className="flex items-center justify-between">
          <Logo />
          <div className="flex gap-1">
            {(['fr', 'ar', 'en'] as Lang[]).map((l) => (
              <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)} className={`h-10 min-w-10 rounded-full px-2 text-sm font-bold ${lang === l ? 'bg-white text-navy-900' : 'text-white/80 hover:bg-white/10'}`}>
                {l.toUpperCase()}
              </button>
            ))}
            <button aria-label={t('a11y.open_panel')} onClick={() => setPanelOpen(true)} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10">
              <Accessibility className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>
        <div className="mt-12 flex-1">
          <p className="mb-3 inline-block rounded-full bg-brand-500/20 px-3 py-1 text-sm font-semibold text-brand-200">{t('welcome.kicker')}</p>
          <h1 className="text-4xl font-extrabold leading-tight">{t('app.slogan')}</h1>
          <p className="mt-4 text-lg text-slate-300">{t('welcome.subtitle')}</p>
          <ul className="mt-8 space-y-3">
            {features.map((f) => (
              <li key={f.title} className="flex gap-3 rounded-3xl bg-white/5 p-4 ring-1 ring-white/10">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand-600">
                  <f.icon className="h-5 w-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-bold">{f.title}</span>
                  <span className="text-sm text-slate-300">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-8 space-y-3">
          <Link to="/register" className="btn btn-primary w-full py-4 text-base">
            {t('auth.create_account')}
          </Link>
          <Link to="/login" className="btn w-full bg-white/10 py-4 text-base text-white hover:bg-white/20">
            {t('auth.login')}
          </Link>
          <div role="note" className="flex gap-3 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-100 ring-1 ring-rose-400/30">
            <Siren className="h-5 w-5 shrink-0" aria-hidden />
            <p>{t('safety.not_emergency')}</p>
          </div>
          <p className="flex items-center justify-center gap-1 text-center text-xs text-slate-400">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden /> {t('welcome.fictional')}
          </p>
        </div>
      </div>
    </main>
  )
}
