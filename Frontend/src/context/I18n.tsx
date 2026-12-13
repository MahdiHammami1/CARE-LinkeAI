import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Lang, Service, SignVocabulary } from '../lib/types'
import en from '../i18n/en'
import fr from '../i18n/fr'
import ar from '../i18n/ar'

const DICTS: Record<Lang, Record<string, string>> = { en, fr, ar }

interface I18nCtx {
  lang: Lang
  dir: 'ltr' | 'rtl'
  setLang: (l: Lang) => void
  t: (key: string, params?: Record<string, string | number>) => string
  svc: (s: Service | null | undefined) => string
  sign: (v: SignVocabulary | null | undefined) => string
  fmtDate: (d: string | Date, opts?: Intl.DateTimeFormatOptions) => string
  fmtTime: (d: string | Date) => string
}

const Ctx = createContext<I18nCtx>(null as never)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('carelink-lang') as Lang) || 'fr')
  const dir = lang === 'ar' ? 'rtl' : 'ltr'
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = dir
    localStorage.setItem('carelink-lang', lang)
  }, [lang, dir])
  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => {
      let s = DICTS[lang][key] ?? DICTS.en[key] ?? key
      if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
      return s
    },
    [lang],
  )
  const locale = lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : 'fr-FR'
  const value = useMemo<I18nCtx>(
    () => ({
      lang, dir, setLang: setLangState, t,
      svc: (s) => (s ? (lang === 'ar' ? s.name_ar : lang === 'en' ? s.name_en : s.name_fr) : '—'),
      sign: (v) => (v ? (lang === 'ar' ? v.label_ar : lang === 'en' ? v.label_en : v.label_fr) : '—'),
      fmtDate: (d, opts) => new Date(d).toLocaleDateString(locale, opts ?? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      fmtTime: (d) => new Date(d).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
    }),
    [lang, dir, t, locale],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useI18n = () => useContext(Ctx)
