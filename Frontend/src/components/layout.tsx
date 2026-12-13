import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Accessibility, Bell, Bot, CalendarCheck, ChartColumn, ClipboardList, CreditCard, Flag, House, Inbox, LayoutDashboard, LogOut, Menu,
  MessageCircle, Moon, Search, Settings, Stethoscope, Sun, Tags, User, Users, Briefcase, Contrast, Type, Minus, Plus, X, Hand,
} from 'lucide-react'
import { useI18n } from '../context/I18n'
import { useAuth } from '../context/Auth'
import { usePrefs } from '../context/Prefs'
import { backend } from '../lib/backend'
import { useLive } from '../lib/api'
import type { AppNotification, Lang } from '../lib/types'
import { Modal, Toggle, useToast } from './ui'
import { speak } from '../lib/ai'

function useUnread(userId: string | null) {
  const { data: notifs } = useLive(async () => (userId ? backend.select('notifications', { eq: { user_id: userId, read: false } }) : []), [userId], ['notifications'])
  const { data: msgs } = useLive(
    async () => {
      if (!userId) return 0
      const convs = [...(await backend.select('conversations', { eq: { patient_id: userId } })), ...(await backend.select('conversations', { eq: { nurse_id: userId } }))]
      if (!convs.length) return 0
      const m = await backend.select('messages', { in: { conversation_id: convs.map((c) => c.id) } })
      return m.filter((x) => x.sender_id !== userId && !x.read_at).length
    },
    [userId],
    ['messages'],
  )
  return { notifCount: notifs?.length ?? 0, msgCount: msgs ?? 0 }
}

/** Shows incoming notifications as toasts, with visual flash / vibration / sound per user preferences. */
export function NotificationWatcher() {
  const { userId } = useAuth()
  const { has } = usePrefs()
  const toast = useToast()
  const { t, lang } = useI18n()
  const [flash, setFlash] = useState(0)
  useEffect(() => {
    if (!userId) return
    return backend.subscribe(['notifications'], (c) => {
      const n = c.row as AppNotification
      if (c.type !== 'INSERT' || n.user_id !== userId) return
      const title = t(`notif.${n.kind}`) !== `notif.${n.kind}` ? t(`notif.${n.kind}`) : n.title
      toast('info', `${title} — ${n.body}`)
      if (has('visual_notifications') || has('sign_language')) setFlash((x) => x + 1)
      if ('vibrate' in navigator) navigator.vibrate?.([120, 60, 120])
      if (!has('sound_off') && !has('sign_language')) beep()
      if (has('tts') || has('screen_reader')) speak(title, lang)
    })
  }, [userId, has, toast, t, lang])
  return flash ? <div key={flash} aria-hidden className="visual-flash pointer-events-none fixed inset-0 z-[1500]" /> : null
}

function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ac = new Ctx()
    const o = ac.createOscillator()
    const g = ac.createGain()
    o.frequency.value = 880
    g.gain.value = 0.05
    o.connect(g).connect(ac.destination)
    o.start()
    o.stop(ac.currentTime + 0.15)
  } catch {
    /* ignore */
  }
}

export function AccessibilityPanel() {
  const { panelOpen, setPanelOpen, theme, setTheme, has, toggleMode, fontScale, setFontScale } = usePrefs()
  const { t, lang, setLang } = useI18n()
  const { profile } = useAuth()
  const nav = useNavigate()
  const readPage = () => {
    const main = document.querySelector('main')
    if (main) speak((main as HTMLElement).innerText.slice(0, 1200), lang)
  }
  return (
    <Modal open={panelOpen} onClose={() => setPanelOpen(false)} title={t('a11y.panel_title')}>
      <div className="space-y-5">
        <div>
          <p className="label">{t('settings.language')}</p>
          <div className="grid grid-cols-3 gap-2">
            {(['fr', 'ar', 'en'] as Lang[]).map((l) => (
              <button key={l} aria-pressed={lang === l} className="chip justify-center" onClick={() => setLang(l)}>
                {l === 'fr' ? 'Français' : l === 'ar' ? 'العربية' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label">{t('settings.theme')}</p>
          <div className="grid grid-cols-3 gap-2">
            {(['light', 'dark', 'system'] as const).map((th) => (
              <button key={th} aria-pressed={theme === th} className="chip justify-center" onClick={() => setTheme(th)}>
                {th === 'light' ? <Sun className="h-4 w-4" aria-hidden /> : th === 'dark' ? <Moon className="h-4 w-4" aria-hidden /> : <Contrast className="h-4 w-4" aria-hidden />}
                {t(`settings.theme_${th}`)}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="label flex items-center gap-2">
            <Type className="h-4 w-4" aria-hidden /> {t('a11y.font_size')} — {Math.round(fontScale * 100)}%
          </p>
          <div className="flex items-center gap-3">
            <button aria-label={t('a11y.smaller')} className="btn btn-outline h-12 w-12 !px-0" onClick={() => setFontScale(Math.max(0.9, +(fontScale - 0.1).toFixed(1)))}>
              <Minus className="h-5 w-5" aria-hidden />
            </button>
            <input aria-label={t('a11y.font_size')} type="range" min={0.9} max={1.6} step={0.1} value={fontScale} onChange={(e) => setFontScale(+e.target.value)} className="flex-1 accent-brand-600" />
            <button aria-label={t('a11y.larger')} className="btn btn-outline h-12 w-12 !px-0" onClick={() => setFontScale(Math.min(1.6, +(fontScale + 0.1).toFixed(1)))}>
              <Plus className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-white/5">
          {['high_contrast', 'large_buttons', 'reduced_motion', 'simplified_ui', 'visual_notifications', 'tts', 'sound_off'].map((m) => (
            <Toggle key={m} checked={has(m)} onChange={() => toggleMode(m)} label={t(`mode.${m}`)} />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn btn-secondary" onClick={readPage}>
            {t('a11y.read_page')}
          </button>
          {profile && profile.role !== 'admin' && (
            <button
              className="btn btn-outline"
              onClick={() => {
                setPanelOpen(false)
                nav(`/${profile.role}/accessibility`)
              }}
            >
              {t('a11y.all_settings')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function AccessibilityFab() {
  const { setPanelOpen } = usePrefs()
  const { t } = useI18n()
  return (
    <button
      onClick={() => setPanelOpen(true)}
      aria-label={t('a11y.open_panel')}
      className="fixed bottom-24 end-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-navy-800 text-white shadow-xl ring-4 ring-white/70 hover:bg-navy-700 dark:bg-brand-600 dark:ring-navy-900 lg:bottom-6"
    >
      <Accessibility className="h-7 w-7" aria-hidden />
    </button>
  )
}

interface NavItem {
  to: string
  icon: typeof House
  label: string
  badge?: number
}

export function MobileShell({ role }: { role: 'patient' | 'nurse' }) {
  const { t } = useI18n()
  const { userId } = useAuth()
  const { msgCount } = useUnread(userId)
  const { data: reqCount } = useLive(
    async () => (role === 'nurse' && userId ? (await backend.select('bookings', { eq: { nurse_id: userId } })).filter((b) => b.status === 'pending' || b.status === 'negotiating').length : 0),
    [userId, role],
    ['bookings'],
  )
  const items: NavItem[] =
    role === 'patient'
      ? [
          { to: '/patient', icon: House, label: t('nav.home') },
          { to: '/patient/search', icon: Search, label: t('nav.search') },
          { to: '/patient/bookings', icon: CalendarCheck, label: t('nav.bookings') },
          { to: '/patient/messages', icon: MessageCircle, label: t('nav.messages'), badge: msgCount },
          { to: '/patient/profile', icon: User, label: t('nav.profile') },
        ]
      : [
          { to: '/nurse', icon: LayoutDashboard, label: t('nav.dashboard') },
          { to: '/nurse/requests', icon: Inbox, label: t('nav.requests'), badge: reqCount ?? 0 },
          { to: '/nurse/missions', icon: Briefcase, label: t('nav.missions') },
          { to: '/nurse/messages', icon: MessageCircle, label: t('nav.messages'), badge: msgCount },
          { to: '/nurse/profile', icon: User, label: t('nav.profile') },
        ]
  const loc = useLocation()
  const hideNav = /\/messages\/[^/]+$/.test(loc.pathname)
  return (
    <div className="mx-auto min-h-dvh max-w-md bg-slate-100 shadow-2xl shadow-navy-900/10 dark:bg-navy-950 md:my-0 md:border-x md:border-slate-200 dark:md:border-white/5">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">
        {t('a11y.skip')}
      </a>
      <main id="main" className={hideNav ? '' : 'pb-28'}>
        <Outlet />
      </main>
      {!hideNav && <AccessibilityFab />}
      {!hideNav && (
        <nav aria-label={t('nav.main')} className="safe-bottom fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md border-t border-slate-200 bg-white/95 backdrop-blur dark:border-white/5 dark:bg-navy-900/95">
          <ul className="grid grid-cols-5">
            {items.map((it) => (
              <li key={it.to}>
                <NavLink
                  to={it.to}
                  end={it.to === '/patient' || it.to === '/nurse'}
                  className={({ isActive }) =>
                    `relative flex min-h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold ${isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500'}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className={`grid h-8 w-14 place-items-center rounded-full transition ${isActive ? 'bg-brand-50 dark:bg-brand-900/40' : ''}`}>
                        <it.icon className="h-5 w-5" aria-hidden />
                      </span>
                      {it.label}
                      {!!it.badge && (
                        <span className="absolute end-3 top-1.5 grid min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white" aria-label={t('common.unread', { n: it.badge })}>
                          {it.badge}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  )
}

export function NotificationBell({ to }: { to: string }) {
  const { userId } = useAuth()
  const { notifCount } = useUnread(userId)
  const nav = useNavigate()
  const { t } = useI18n()
  return (
    <button aria-label={t('notif.title') + (notifCount ? ` (${notifCount})` : '')} onClick={() => nav(to)} className="relative grid h-11 w-11 place-items-center rounded-full bg-white text-navy-900 shadow-sm dark:bg-navy-800 dark:text-white">
      <Bell className="h-5 w-5" aria-hidden />
      {!!notifCount && <span className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{notifCount}</span>}
    </button>
  )
}

export function AdminShell() {
  const { t } = useI18n()
  const { profile, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const items: NavItem[] = [
    { to: '/admin', icon: LayoutDashboard, label: t('admin.overview') },
    { to: '/admin/patients', icon: Users, label: t('admin.patients') },
    { to: '/admin/nurses', icon: Stethoscope, label: t('admin.nurses') },
    { to: '/admin/bookings', icon: ClipboardList, label: t('admin.bookings') },
    { to: '/admin/services', icon: Tags, label: t('admin.services') },
    { to: '/admin/payments', icon: CreditCard, label: t('admin.payments') },
    { to: '/admin/reports', icon: Flag, label: t('admin.reports') },
    { to: '/admin/ai', icon: Bot, label: t('admin.ai') },
    { to: '/admin/inclusion', icon: ChartColumn, label: t('admin.inclusion') },
    { to: '/admin/settings', icon: Settings, label: t('admin.settings') },
  ]
  const side = (
    <nav aria-label={t('nav.main')} className="flex h-full flex-col gap-1 p-4">
      <Logo />
      <ul className="mt-6 flex-1 space-y-1">
        {items.map((it) => (
          <li key={it.to}>
            <NavLink
              to={it.to}
              end={it.to === '/admin'}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold ${isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-white/5'}`}
            >
              <it.icon className="h-5 w-5" aria-hidden />
              {it.label}
            </NavLink>
          </li>
        ))}
      </ul>
      <div className="rounded-2xl bg-white/5 p-3 text-sm text-slate-300">
        <p className="font-semibold text-white">{profile?.full_name}</p>
        <p className="truncate text-xs">{profile?.email}</p>
        <button className="mt-2 flex items-center gap-2 text-rose-300 hover:text-rose-200" onClick={signOut}>
          <LogOut className="h-4 w-4" aria-hidden /> {t('auth.logout')}
        </button>
      </div>
    </nav>
  )
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 bg-navy-900 lg:block">{side}</aside>
      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <aside className="w-72 bg-navy-900">{side}</aside>
          <button aria-label={t('common.close')} className="flex-1 bg-black/50" onClick={() => setOpen(false)}>
            <X className="ms-auto me-4 mt-4 h-6 w-6 text-white" aria-hidden />
          </button>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-white/5 dark:bg-navy-900/90 lg:hidden">
          <button aria-label={t('nav.menu')} className="btn btn-ghost h-10 w-10 !px-0" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" aria-hidden />
          </button>
          <Logo dark />
        </div>
        <main id="main" className="mx-auto max-w-7xl p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
      <AccessibilityFab />
    </div>
  )
}

export function Logo({ dark, big }: { dark?: boolean; big?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`grid place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-lg shadow-brand-600/30 ${big ? 'h-14 w-14' : 'h-10 w-10'}`}>
        <Hand className={big ? 'h-8 w-8' : 'h-5 w-5'} aria-hidden />
      </span>
      <span className={`font-extrabold tracking-tight ${big ? 'text-3xl' : 'text-lg'} ${dark ? 'text-navy-900 dark:text-white' : 'text-white'}`}>
        CareLink <span className="text-brand-400">AI</span>
      </span>
    </div>
  )
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="px-4 pt-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function DemoModeBanner() {
  const { t } = useI18n()
  if (backend.mode !== 'demo') return null
  return <div className="bg-amber-400 px-3 py-1 text-center text-xs font-semibold text-amber-950">{t('common.demo_backend')}</div>
}
