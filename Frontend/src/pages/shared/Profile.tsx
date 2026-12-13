import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Accessibility, Bell, Camera, ChevronRight, Flag, Hand, LogOut, Pencil, RotateCcw, Star, Wallet } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { usePrefs } from '../../context/Prefs'
import { Avatar, Field, Modal, PageHeader, Spinner, VerifiedBadge, useAction } from '../../components/ui'
import { backend } from '../../lib/backend'
import { useLive } from '../../lib/api'
import { formatTND } from '../../lib/pricing'
import type { Lang } from '../../lib/types'

export default function ProfilePage({ role }: { role: 'patient' | 'nurse' }) {
  const { t, lang, setLang, fmtDate } = useI18n()
  const { profile, patient, nurse, signOut, refresh, userId } = useAuth()
  const { theme, setTheme } = usePrefs()
  const { busy, run } = useAction()
  const [edit, setEdit] = useState(false)
  const [form, setForm] = useState({ full_name: profile?.full_name ?? '', phone: profile?.phone ?? '', address: patient?.address ?? '' })

  const { data: stats } = useLive(
    async () => {
      if (role !== 'nurse') return null
      const [pays, reviews] = await Promise.all([backend.select('payments', { eq: { nurse_id: userId! }, order: { column: 'created_at', ascending: false } }), backend.select('reviews', { eq: { target_id: userId!, direction: 'patient_to_nurse' }, order: { column: 'created_at', ascending: false } })])
      return { pays, reviews }
    },
    [userId, role],
    ['payments', 'reviews'],
  )

  const uploadAvatar = (f: File) =>
    run(async () => {
      const url = await backend.upload('avatars', `${userId}/avatar-${Date.now()}`, f)
      await backend.update('profiles', userId!, { avatar_url: url })
      await refresh()
    }, t('common.saved'))

  const save = () =>
    run(async () => {
      if (form.full_name.trim().length < 3) throw new Error(t('val.name'))
      await backend.update('profiles', userId!, { full_name: form.full_name.trim(), phone: form.phone.trim() })
      if (role === 'patient' && form.address.trim().length >= 5) await backend.update('patients', userId!, { address: form.address.trim() })
      await refresh()
      setEdit(false)
    }, t('common.saved'))

  const links = [
    { to: `/${role}/accessibility`, icon: Accessibility, label: t('a11y.settings_title') },
    { to: `/${role}/sign-language`, icon: Hand, label: t('home.sign_ai') },
    { to: `/${role}/notifications`, icon: Bell, label: t('notif.title') },
    { to: `/${role}/reports`, icon: Flag, label: t('report.my_reports') },
    ...(role === 'nurse' ? [{ to: '/nurse/profile/edit', icon: Pencil, label: t('nurse.edit_pro') }] : []),
  ]
  const net = (stats?.pays ?? []).reduce((s, p) => s + p.amount - p.commission, 0)

  return (
    <div>
      <PageHeader title={t('nav.profile')} />
      <div className="space-y-4 px-4 pb-6">
        <section className="card flex items-center gap-4 p-5">
          <label className="relative cursor-pointer" aria-label={t('reg.profile_picture')}>
            <Avatar profile={profile} size={72} />
            <span className="absolute -bottom-1 -end-1 grid h-8 w-8 place-items-center rounded-full bg-brand-600 text-white ring-4 ring-white dark:ring-navy-800"><Camera className="h-4 w-4" aria-hidden /></span>
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])} />
          </label>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold">{profile?.full_name}</p>
            <p className="truncate text-sm text-slate-500">{profile?.email}</p>
            <p className="text-sm text-slate-500">{profile?.phone}</p>
            {nurse && <div className="mt-1"><VerifiedBadge status={nurse.verification_status} /></div>}
          </div>
          <button className="btn btn-ghost h-11 w-11 !px-0" aria-label={t('common.edit')} onClick={() => setEdit(true)}><Pencil className="h-5 w-5" aria-hidden /></button>
        </section>

        {nurse && nurse.verification_status !== 'verified' && (
          <p className="rounded-3xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{nurse.verification_status === 'pending' ? t('verif.pending_text') : t('verif.rejected_text', { note: nurse.verification_note ?? '' })}</p>
        )}

        {role === 'nurse' && stats && (
          <div className="grid grid-cols-2 gap-3">
            <div className="card p-4"><Star className="h-5 w-5 text-amber-400" aria-hidden /><p className="mt-1 text-2xl font-extrabold">{nurse?.rating_avg || '—'}</p><p className="text-xs text-slate-500">{t('nurse.reviews')} ({nurse?.rating_count})</p></div>
            <div className="card p-4"><Wallet className="h-5 w-5 text-brand-600" aria-hidden /><p className="mt-1 text-2xl font-extrabold">{formatTND(Math.round(net), lang)}</p><p className="text-xs text-slate-500">{t('earn.total_net')}</p></div>
          </div>
        )}

        <nav className="card divide-y divide-slate-100 dark:divide-white/5">
          {links.map((l) => (
            <Link key={l.to} to={l.to} className="flex min-h-14 items-center gap-3 px-5 font-medium">
              <l.icon className="h-5 w-5 text-brand-600" aria-hidden /> <span className="flex-1">{l.label}</span> <ChevronRight className="h-5 w-5 text-slate-400 rtl:rotate-180" aria-hidden />
            </Link>
          ))}
        </nav>

        <section className="card space-y-4 p-5">
          <div>
            <p className="label">{t('settings.language')}</p>
            <div className="grid grid-cols-3 gap-2">
              {(['fr', 'ar', 'en'] as Lang[]).map((l) => (
                <button key={l} aria-pressed={lang === l} className="chip justify-center" onClick={() => { setLang(l); backend.update('profiles', userId!, { language: l }).catch(() => {}) }}>
                  {l === 'fr' ? 'Français' : l === 'ar' ? 'العربية' : 'English'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">{t('settings.theme')}</p>
            <div className="grid grid-cols-3 gap-2">
              {(['light', 'dark', 'system'] as const).map((th) => <button key={th} aria-pressed={theme === th} className="chip justify-center" onClick={() => setTheme(th)}>{t(`settings.theme_${th}`)}</button>)}
            </div>
          </div>
        </section>

        {role === 'nurse' && stats && (
          <>
            <section className="card p-5">
              <h2 className="mb-3 font-bold">{t('earn.history')}</h2>
              {!stats.pays.length ? <p className="text-sm text-slate-500">{t('earn.none')}</p> : (
                <ul className="divide-y divide-slate-100 text-sm dark:divide-white/5">
                  {stats.pays.slice(0, 8).map((p) => (
                    <li key={p.id} className="flex justify-between py-2"><span>{fmtDate(p.created_at, { day: 'numeric', month: 'short', year: 'numeric' })} · {t(`pay.${p.method}`)}</span><span className="font-semibold">{formatTND(p.amount - p.commission, lang)}</span></li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-bold">{t('nurse.reviews')}</h2>
              {!stats.reviews.length ? <p className="text-sm text-slate-500">{t('nurse.no_reviews')}</p> : (
                <ul className="space-y-2 text-sm">
                  {stats.reviews.slice(0, 5).map((r) => <li key={r.id} className="rounded-2xl bg-slate-50 p-3 dark:bg-white/5"><span className="text-amber-500">{'★'.repeat(r.rating)}</span> {r.comment}</li>)}
                </ul>
              )}
            </section>
          </>
        )}

        <button className="btn btn-outline w-full text-rose-600" onClick={signOut}><LogOut className="h-5 w-5" aria-hidden /> {t('auth.logout')}</button>
        {backend.resetDemo && (
          <button className="btn btn-ghost w-full text-xs" onClick={() => confirm(t('demo.reset_confirm')) && backend.resetDemo!()}><RotateCcw className="h-4 w-4" aria-hidden /> {t('demo.reset')}</button>
        )}
      </div>

      <Modal open={edit} onClose={() => setEdit(false)} title={t('common.edit')}>
        <div className="space-y-4">
          <Field label={t('auth.full_name')}><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
          <Field label={t('auth.phone')}><input className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          {role === 'patient' && <Field label={t('book.address')}><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>}
          <button className="btn btn-primary w-full" disabled={busy} onClick={save}>{busy && <Spinner />} {t('common.save')}</button>
        </div>
      </Modal>
    </div>
  )
}
