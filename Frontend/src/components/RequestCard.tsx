import { Link, useNavigate } from 'react-router-dom'
import { CalendarClock, Check, FileText, HandCoins, MapPin, MessageCircle, X, Zap } from 'lucide-react'
import { useI18n } from '../context/I18n'
import { Avatar, StatusBadge, Spinner, useAction } from './ui'
import { backend } from '../lib/backend'
import { bookingServiceLabel } from '../lib/api'
import { formatTND } from '../lib/pricing'
import type { NurseBookingItem } from '../lib/nurseData'
import type { Conversation, Service } from '../lib/types'

export function RequestCard({ item, services }: { item: NurseBookingItem; services: Service[] }) {
  const { t, svc, lang, fmtDate } = useI18n()
  const nav = useNavigate()
  const { busy, run } = useAction()
  const { booking: b, patient, prefs, activeOffer, distance } = item
  const theirOffer = activeOffer && activeOffer.author_role === 'patient'
  const modes = [...new Set([...(prefs?.modes ?? []), ...b.accessibility_requirements])]
  const message = () =>
    run(async () => {
      const c = await backend.rpc<Conversation>('get_or_create_conversation', { patient_id: b.patient_id, booking_id: b.id })
      nav(`/nurse/messages/${c.id}`)
    })
  return (
    <article className="card space-y-3 p-4 animate-pop">
      <Link to={`/nurse/requests/${b.id}`} className="flex items-center gap-3">
        <Avatar profile={patient} size={48} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{bookingServiceLabel(b, services, svc)}</p>
          <p className="truncate text-sm text-slate-500">{patient?.full_name}</p>
        </div>
        <div className="text-end">
          <p className="text-xl font-extrabold text-brand-700 dark:text-brand-300">{formatTND(b.current_price, lang)}</p>
          <StatusBadge status={b.status} />
        </div>
      </Link>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1">{b.is_immediate ? <Zap className="h-4 w-4 text-amber-500" aria-hidden /> : <CalendarClock className="h-4 w-4" aria-hidden />} {b.is_immediate ? t('book.immediate') : fmtDate(b.scheduled_at)}</span>
        {distance != null && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden /> ~{distance.toFixed(1)} km</span>}
        {b.attachments.length > 0 && <span className="inline-flex items-center gap-1"><FileText className="h-4 w-4" aria-hidden /> {t('req.attachments', { n: b.attachments.length })}</span>}
      </div>
      {modes.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label={t('req.a11y')}>
          {modes.slice(0, 5).map((m) => <span key={m} className="badge bg-violet-50 px-2.5 py-1 text-violet-800 dark:bg-violet-900/30 dark:text-violet-100">{t(`mode.${m}`)}</span>)}
        </div>
      )}
      {(b.description || b.instructions) && <p className="line-clamp-2 rounded-2xl bg-slate-50 p-3 text-sm dark:bg-white/5">{b.description}{b.instructions ? ` — ${b.instructions}` : ''}</p>}
      {!theirOffer && activeOffer && <p className="text-sm font-semibold text-slate-500">{t('req.waiting_patient', { v: formatTND(activeOffer.amount, lang) })}</p>}
      <div className="grid grid-cols-4 gap-2">
        <button className="btn btn-primary col-span-2" disabled={busy || !theirOffer} onClick={() => activeOffer && run(() => backend.rpc('accept_offer', { offer_id: activeOffer.id }), t('offer.accepted_toast'))}>
          {busy ? <Spinner /> : <Check className="h-4 w-4" aria-hidden />} {t('req.accept')}
        </button>
        <Link to={`/nurse/requests/${b.id}`} className="btn btn-secondary !px-0" aria-label={t('offer.counter')}><HandCoins className="h-5 w-5" aria-hidden /></Link>
        <button className="btn btn-outline !px-0" aria-label={t('offer.message')} onClick={message}><MessageCircle className="h-5 w-5" aria-hidden /></button>
      </div>
      <button className="btn btn-ghost w-full !min-h-9 text-sm text-rose-600" disabled={busy} onClick={() => confirm(t('offer.reject_confirm')) && run(() => backend.rpc('reject_booking', { booking_id: b.id, reason: '' }), t('offer.rejected_toast'))}>
        <X className="h-4 w-4" aria-hidden /> {t('offer.reject_request')}
      </button>
    </article>
  )
}
