import { Link } from 'react-router-dom'
import { Clock, Ear, Languages, MapPin, Sparkles } from 'lucide-react'
import { useI18n } from '../context/I18n'
import type { NurseView, Service } from '../lib/types'
import { Avatar, Stars, VerifiedBadge } from './ui'
import { formatTND } from '../lib/pricing'

export function NurseCard({ n, services, serviceId, compact }: { n: NurseView; services: Service[]; serviceId?: string; compact?: boolean }) {
  const { t, svc, lang } = useI18n()
  const prices = n.specialties.map((s) => n.nurse.prices[s] ?? services.find((x) => x.id === s)?.avg_price ?? 0).filter(Boolean)
  const price = serviceId ? (n.nurse.prices[serviceId] ?? services.find((x) => x.id === serviceId)?.avg_price) : prices.length ? Math.min(...prices) : null
  return (
    <Link to={`/patient/nurses/${n.nurse.id}`} className="card block p-4 transition hover:ring-2 hover:ring-brand-500" aria-label={`${n.profile.full_name}, ${t('nurse.view_profile')}`}>
      <div className="flex gap-3">
        <div className="relative">
          <Avatar profile={n.profile} size={compact ? 52 : 60} />
          <span className={`absolute bottom-0 end-0 h-4 w-4 rounded-full border-2 border-white dark:border-navy-800 ${n.availableNow ? 'bg-emerald-500' : 'bg-slate-400'}`} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-bold">{n.profile.full_name}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <VerifiedBadge status={n.nurse.verification_status} />
                <Stars value={n.nurse.rating_avg} count={n.nurse.rating_count} />
              </div>
            </div>
            <div className="text-end">
              <p className="text-xs text-slate-500">{serviceId ? t('nurse.price') : t('nurse.from')}</p>
              <p className="font-extrabold text-brand-700 dark:text-brand-300">{formatTND(price, lang)}</p>
            </div>
          </div>
          <p className="mt-1.5 truncate text-sm text-slate-600 dark:text-slate-300">{n.specialties.map((s) => svc(services.find((x) => x.id === s))).join(' · ')}</p>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            {n.distanceKm != null && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden /> {n.distanceKm.toFixed(1)} km
              </span>
            )}
            {n.etaMin != null && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden /> ~{n.etaMin} min
              </span>
            )}
            <span className={`inline-flex items-center gap-1 ${n.availableNow ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{n.availableNow ? t('nurse.available_now') : t('nurse.unavailable_now')}</span>
            <span className="inline-flex items-center gap-1">
              <Languages className="h-3.5 w-3.5" aria-hidden /> {n.nurse.languages.map((l) => t(`lang.${l}`)).join(', ')}
            </span>
            {n.nurse.sign_language && (
              <span className="inline-flex items-center gap-1 text-brand-700 dark:text-brand-300">
                <Ear className="h-3.5 w-3.5" aria-hidden /> {t('nurse.lst')}
              </span>
            )}
          </div>
          {n.match && n.match.eligible && !compact && (
            <div className="mt-2 rounded-2xl bg-brand-50 p-2 text-xs text-brand-900 dark:bg-brand-900/30 dark:text-brand-100">
              <p className="flex items-center gap-1 font-bold">
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t('match.score', { n: n.match.score })}
              </p>
              {n.match.reasons.length > 0 && <p className="mt-0.5">{n.match.reasons.slice(0, 3).map((r) => t(r)).join(' · ')}</p>}
            </div>
          )}
        </div>
      </div>
    </Link>
  )
}
