import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogIn } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Field, PageHeader, Spinner } from '../../components/ui'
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
      </div>
    </main>
  )
}
