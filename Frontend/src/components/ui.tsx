import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Bandage, BadgeCheck, Brain, CircleCheck, ClipboardList, Clock, Droplet, Ear, Eye, Hand, HandHeart, HeartPulse, Inbox,
  Loader2, MessageSquare, Plus, Star, Stethoscope, Syringe, Waves, X, type LucideIcon,
} from 'lucide-react'
import { useI18n } from '../context/I18n'
import type { BookingStatus, Profile } from '../lib/types'

export const ICONS: Record<string, LucideIcon> = { Bandage, Syringe, HeartPulse, Droplet, Stethoscope, HandHeart, ClipboardList, Plus, Eye, Ear, Hand, MessageSquare, Brain, Waves }
export function DynIcon({ name, className }: { name: string; className?: string }) {
  const I = ICONS[name] ?? Plus
  return <I className={className} aria-hidden />
}

const COLORS = ['bg-teal-500', 'bg-sky-500', 'bg-indigo-500', 'bg-amber-500', 'bg-rose-500', 'bg-emerald-600', 'bg-violet-500', 'bg-cyan-600']
export function Avatar({ profile, size = 48, ring }: { profile: Pick<Profile, 'full_name' | 'avatar_url'> | null | undefined; size?: number; ring?: boolean }) {
  const name = profile?.full_name ?? '?'
  const initials = name.split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase()
  const color = COLORS[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]
  const cls = `shrink-0 rounded-full object-cover ${ring ? 'ring-4 ring-white dark:ring-navy-800' : ''}`
  if (profile?.avatar_url) return <img src={profile.avatar_url} alt="" width={size} height={size} className={cls} style={{ width: size, height: size }} />
  return (
    <div aria-hidden className={`${cls} ${color} grid place-items-center font-bold text-white`} style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials}
    </div>
  )
}

export function Stars({ value, count, size = 14 }: { value: number; count?: number; size?: number }) {
  const { t } = useI18n()
  return (
    <span className="inline-flex items-center gap-1 text-sm" aria-label={t('a11y.rating', { v: value.toFixed(1), n: count ?? 0 })}>
      <Star className="fill-amber-400 text-amber-400" style={{ width: size, height: size }} aria-hidden />
      <span className="font-semibold">{value ? value.toFixed(1) : '—'}</span>
      {count != null && <span className="text-slate-500">({count})</span>}
    </span>
  )
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n}/5`} onClick={() => onChange(n)} className="grid h-12 w-12 place-items-center rounded-xl hover:bg-amber-50 dark:hover:bg-white/5">
          <Star className={`h-8 w-8 ${n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} aria-hidden />
        </button>
      ))}
    </div>
  )
}

export function VerifiedBadge({ status }: { status: string }) {
  const { t } = useI18n()
  if (status === 'verified')
    return (
      <span className="badge bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
        <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
        {t('nurse.verified')}
      </span>
    )
  return <span className="badge bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-200">{t(`verif.${status}`)}</span>
}

const STATUS_STYLE: Record<BookingStatus, string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  negotiating: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  confirmed: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  on_the_way: 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200',
  arrived: 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200',
  in_progress: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
  completed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  cancelled: 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  expired: 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-400',
}
export function StatusBadge({ status }: { status: BookingStatus }) {
  const { t } = useI18n()
  return <span className={`badge ${STATUS_STYLE[status]}`}>{t(`status.${status}`)}</span>
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <Loader2 className={`${className} animate-spin`} aria-hidden />
}

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n()
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 py-16 text-slate-500">
      <Spinner className="h-8 w-8 text-brand-600" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}

export function Skeleton({ className = 'h-20' }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-3xl bg-slate-200 dark:bg-white/5 ${className}`} />
}

export function Empty({ title, text, action, icon: I = Inbox }: { title: string; text?: string; action?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-slate-200 px-6 py-10 text-center dark:border-white/10">
      <I className="h-10 w-10 text-slate-400" aria-hidden />
      <p className="font-semibold">{title}</p>
      {text && <p className="max-w-xs text-sm text-slate-500">{text}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n()
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-3xl bg-rose-50 px-6 py-8 text-center text-rose-800 dark:bg-rose-900/20 dark:text-rose-200">
      <AlertTriangle className="h-8 w-8" aria-hidden />
      <p className="font-semibold">{t('common.error')}</p>
      <p className="text-sm">{message}</p>
      {onRetry && (
        <button className="btn btn-outline" onClick={onRetry}>
          {t('common.retry')}
        </button>
      )}
    </div>
  )
}

export function PageHeader({ title, back, actions, subtitle }: { title: string; back?: boolean | string; actions?: ReactNode; subtitle?: string }) {
  const nav = useNavigate()
  const { t } = useI18n()
  return (
    <header className="sticky top-0 z-20 flex items-center gap-2 bg-slate-100/90 px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] backdrop-blur dark:bg-navy-950/90">
      {back && (
        <button aria-label={t('common.back')} className="btn btn-ghost -ms-2 h-11 w-11 !px-0" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
          <ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-bold">{title}</h1>
        {subtitle && <p className="truncate text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions}
    </header>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const { t } = useI18n()
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-navy-950/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`animate-pop max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] dark:bg-navy-800 sm:rounded-3xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <button aria-label={t('common.close')} className="btn btn-ghost h-10 w-10 !px-0" onClick={onClose}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && (
        <span role="alert" className="mt-1 block text-sm font-medium text-rose-600">
          {error}
        </span>
      )}
    </label>
  )
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (b: boolean) => void; label: string; description?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 py-2 text-start">
      <span>
        <span className="block font-medium">{label}</span>
        {description && <span className="block text-sm opacity-75">{description}</span>}
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition ${checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-white/20'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'start-6' : 'start-1'}`} />
      </span>
    </button>
  )
}

export function DemoBadge({ text }: { text?: string }) {
  const { t } = useI18n()
  return <span className="badge bg-amber-100 text-amber-900 ring-1 ring-amber-300 dark:bg-amber-900/40 dark:text-amber-100">⚠ {text ?? t('common.demo')}</span>
}

// ------------------- Toasts -------------------
interface Toast {
  id: number
  kind: 'success' | 'error' | 'info'
  text: string
}
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[2000] flex flex-col items-center gap-2 px-3">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`animate-pop pointer-events-auto flex max-w-md items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium shadow-lg ${
              t.kind === 'error' ? 'bg-rose-600 text-white' : t.kind === 'success' ? 'bg-brand-700 text-white' : 'bg-navy-800 text-white'
            }`}
          >
            {t.kind === 'success' ? <CircleCheck className="h-5 w-5 shrink-0" aria-hidden /> : t.kind === 'error' ? <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden /> : <Clock className="h-5 w-5 shrink-0" aria-hidden />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/** Runs an async action with busy state + error toast. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(true)
      try {
        const r = await fn()
        if (success) toast('success', success)
        return r
      } catch (e) {
        toast('error', (e as Error).message)
        return undefined
      } finally {
        setBusy(false)
      }
    },
    [toast],
  )
  return { busy, run }
}
