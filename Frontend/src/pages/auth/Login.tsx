import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogIn, Shield, Stethoscope, User } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Field, PageHeader, Spinner } from '../../components/ui'
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../../lib/backend/seed'
import { backend } from '../../lib/backend'
import { homeFor } from '../../lib/routes'

export default function Login() {
  const { t } = useI18n()
  const { signIn } = useAuth()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const doLogin = async (e: string, p: string, key: string) => {
    setError('')
    setBusy(key)
    try {
      const profile = await signIn(e, p)
      nav(homeFor(profile.role), { replace: true })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    if (!email.includes('@') || password.length < 6) return setError(t('auth.invalid_credentials'))
    doLogin(email, password, 'form')
  }

  return (
    <main id="main" className="mx-auto min-h-dvh max-w-md">
      <PageHeader title={t('auth.login')} back="/" />
      <div className="space-y-6 px-4 pb-10">
        <form onSubmit={submit} className="card space-y-4 p-5" noValidate>
          <Field label={t('auth.email')}>
            <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label={t('auth.password')}>
            <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && (
            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-700 dark:bg-rose-900/30 dark:text-rose-200">
              {error}
            </p>
          )}
          <button className="btn btn-primary w-full py-3.5" disabled={!!busy}>
            {busy === 'form' ? <Spinner /> : <LogIn className="h-5 w-5" aria-hidden />} {t('auth.login')}
          </button>
          <p className="text-center text-sm text-slate-500">
            {t('auth.no_account')}{' '}
            <Link to="/register" className="font-semibold text-brand-600">
              {t('auth.create_account')}
            </Link>
          </p>
        </form>

        {(backend.mode === 'demo' || import.meta.env.VITE_DEMO_ACCOUNTS === 'true') && (
          <section aria-labelledby="demo-title" className="rounded-3xl border-2 border-dashed border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-900/10">
            <h2 id="demo-title" className="font-bold text-amber-900 dark:text-amber-200">
              {t('auth.demo_accounts')}
            </h2>
            <p className="mb-3 text-sm text-amber-800 dark:text-amber-300">{t('auth.demo_hint', { pw: DEMO_PASSWORD })}</p>
            <ul className="space-y-2">
              {DEMO_ACCOUNTS.map((a) => {
                const I = a.role === 'admin' ? Shield : a.role === 'nurse' ? Stethoscope : User
                return (
                  <li key={a.email}>
                    <button onClick={() => doLogin(a.email, DEMO_PASSWORD, a.email)} disabled={!!busy} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3 text-start shadow-sm hover:ring-2 hover:ring-brand-500 dark:bg-navy-800">
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
                        {busy === a.email ? <Spinner /> : <I className="h-5 w-5" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{a.name}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {t(`role.${a.role}`)} · {a.note}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            <p className="mt-3 text-xs text-amber-800 dark:text-amber-300">{t('auth.demo_tabs')}</p>
          </section>
        )}
      </div>
    </main>
  )
}
