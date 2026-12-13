import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Banknote, Check, CircleCheck, CreditCard, HandCoins, Minus, Plus, Printer, Sparkles, X, Clock } from 'lucide-react'
import { useI18n } from '../context/I18n'
import type { AccessibilityPreferences, Booking, BookingOffer, BookingStatus, BookingStatusHistory, Payment, Profile } from '../lib/types'
import { formatTND } from '../lib/pricing'
import { backend } from '../lib/backend'
import { Field, Spinner, StarInput, useAction } from './ui'

const FLOW: BookingStatus[] = ['pending', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'in_progress', 'completed']

export function StatusTimeline({ booking, history }: { booking: Booking; history: BookingStatusHistory[] }) {
  const { t, fmtTime, fmtDate } = useI18n()
  const terminal = ['cancelled', 'rejected', 'expired'].includes(booking.status)
  const reached = new Map(history.map((h) => [h.status, h.created_at]))
  const currentIdx = FLOW.indexOf(booking.status)
  const steps = terminal ? [...FLOW.filter((s) => reached.has(s)), booking.status] : FLOW.filter((s) => s !== 'negotiating' || reached.has('negotiating'))
  return (
    <ol className="relative space-y-0" aria-label={t('booking.timeline')}>
      {steps.map((s, i) => {
        const done = reached.has(s) || (!terminal && FLOW.indexOf(s) <= currentIdx)
        const current = s === booking.status
        const bad = ['cancelled', 'rejected', 'expired'].includes(s)
        return (
          <li key={s} className="relative flex gap-3 pb-4 last:pb-0" aria-current={current ? 'step' : undefined}>
            {i < steps.length - 1 && <span aria-hidden className={`absolute start-[15px] top-8 h-[calc(100%-1.5rem)] w-0.5 ${done ? 'bg-brand-500' : 'bg-slate-200 dark:bg-white/10'}`} />}
            <span className={`relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full ${bad ? 'bg-rose-500 text-white' : current ? 'bg-brand-600 text-white ring-4 ring-brand-200 dark:ring-brand-900' : done ? 'bg-brand-500 text-white' : 'bg-slate-200 text-slate-500 dark:bg-white/10'}`}>
              {bad ? <X className="h-4 w-4" aria-hidden /> : done ? <Check className="h-4 w-4" aria-hidden /> : <span className="text-xs font-bold">{i + 1}</span>}
            </span>
            <div className="pt-1">
              <p className={`text-sm ${current ? 'font-bold' : done ? 'font-semibold' : 'text-slate-500'}`}>{t(`status.${s}`)}</p>
              {reached.get(s) && <p className="text-xs text-slate-500">{fmtDate(reached.get(s)!, { day: 'numeric', month: 'short' })} · {fmtTime(reached.get(s)!)}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Countdown({ until }: { until: string }) {
  const { t } = useI18n()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(i)
  }, [])
  const ms = new Date(until).getTime() - now
  if (ms <= 0) return <span className="text-rose-600">{t('offer.expired')}</span>
  const m = Math.floor(ms / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  return <span>{t('offer.expires_in', { t: `${m}:${String(s).padStart(2, '0')}` })}</span>
}

export function NegotiationPanel({ booking, offers, myId, role, min, max, onMessage }: { booking: Booking; offers: BookingOffer[]; myId: string; role: 'patient' | 'nurse'; min: number; max: number; onMessage: () => void }) {
  const { t, lang, fmtTime, fmtDate } = useI18n()
  const { busy, run } = useAction()
  const active = offers.find((o) => o.status === 'active')
  const mine = active?.author_id === myId
  const [counter, setCounter] = useState(false)
  const [amount, setAmount] = useState(active ? active.amount + (role === 'nurse' ? 5 : 0) : 0)
  const [note, setNote] = useState('')
  useEffect(() => {
    if (active) setAmount(Math.min(max, active.amount + (role === 'nurse' ? 5 : 2)))
  }, [active?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = booking.status === 'pending' || booking.status === 'negotiating'

  return (
    <section className="card space-y-4 p-5" aria-labelledby="neg-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="neg-title" className="flex items-center gap-2 font-bold"><HandCoins className="h-5 w-5 text-brand-600" aria-hidden /> {t('offer.title')}</h2>
        {open && <span className="flex items-center gap-1 text-xs font-semibold text-slate-500"><Clock className="h-3.5 w-3.5" aria-hidden /><Countdown until={booking.expires_at} /></span>}
      </div>

      {open && active && (
        <div className={`rounded-2xl p-4 ${mine ? 'bg-slate-50 dark:bg-white/5' : 'bg-brand-50 ring-2 ring-brand-500 dark:bg-brand-900/30'}`} aria-live="polite">
          <p className="text-sm text-slate-600 dark:text-slate-300">{mine ? t('offer.your_offer_waiting') : t(`offer.incoming_from_${active.author_role}`)}</p>
          <p className="text-4xl font-extrabold text-brand-700 dark:text-brand-300">{formatTND(active.amount, lang)}</p>
          {active.note && <p className="mt-1 text-sm italic">“{active.note}”</p>}
          <p className="mt-1 text-xs text-slate-500">{t('offer.estimate', { v: formatTND(booking.estimated_price, lang) })}</p>
        </div>
      )}

      {open && !counter && (
        <div className="grid gap-2">
          {!mine && active && (
            <button className="btn btn-primary py-3.5 text-base" disabled={busy} onClick={() => run(() => backend.rpc('accept_offer', { offer_id: active.id }), t('offer.accepted_toast'))}>
              {busy ? <Spinner /> : <CircleCheck className="h-5 w-5" aria-hidden />} {t('offer.accept', { v: formatTND(active.amount, lang) })}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-secondary" onClick={() => setCounter(true)}>
              {role === 'nurse' ? <ArrowUp className="h-4 w-4" aria-hidden /> : <HandCoins className="h-4 w-4" aria-hidden />} {mine ? t('offer.revise') : t('offer.counter')}
            </button>
            <button className="btn btn-outline" onClick={onMessage}>{role === 'nurse' ? t('offer.request_info') : t('offer.message')}</button>
          </div>
          <button className="btn btn-ghost text-rose-600" disabled={busy} onClick={() => confirm(t('offer.reject_confirm')) && run(() => backend.rpc('reject_booking', { booking_id: booking.id, reason: '' }), t('offer.rejected_toast'))}>
            <X className="h-4 w-4" aria-hidden /> {role === 'nurse' ? t('offer.reject_request') : t('offer.reject_and_close')}
          </button>
        </div>
      )}

      {open && counter && (
        <div className="space-y-3 rounded-2xl bg-slate-50 p-4 dark:bg-white/5">
          <p className="label text-center">{t('offer.new_amount')}</p>
          <div className="flex items-center justify-center gap-4">
            <button className="btn btn-outline h-12 w-12 !rounded-full !px-0" aria-label={t('book.decrease')} onClick={() => setAmount(Math.max(min, amount - 1))}><Minus className="h-5 w-5" aria-hidden /></button>
            <input aria-label={t('offer.new_amount')} type="number" value={amount} min={min} max={max} onChange={(e) => setAmount(Math.round(+e.target.value))} className="w-24 bg-transparent text-center text-3xl font-extrabold outline-none" />
            <button className="btn btn-outline h-12 w-12 !rounded-full !px-0" aria-label={t('book.increase')} onClick={() => setAmount(Math.min(max, amount + 1))}><Plus className="h-5 w-5" aria-hidden /></button>
          </div>
          <p className="text-center text-xs text-slate-500">{t('book.price_range', { min, max })}</p>
          <Field label={t('offer.note')}>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={role === 'nurse' ? t('offer.note_ph_nurse') : ''} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-outline" onClick={() => setCounter(false)}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={busy || amount < min || amount > max} onClick={async () => { if (await run(() => backend.rpc('submit_offer', { booking_id: booking.id, amount, note }), t('offer.sent_toast'))) { setCounter(false); setNote('') } }}>
              {busy && <Spinner />} {t('offer.send', { v: formatTND(amount, lang) })}
            </button>
          </div>
        </div>
      )}

      {!open && booking.agreed_price != null && (
        <div className="rounded-2xl bg-emerald-50 p-4 text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100">
          <p className="text-sm">{t('offer.agreed')}</p>
          <p className="text-3xl font-extrabold">{formatTND(booking.agreed_price, lang)}</p>
          <p className="mt-1 text-xs">{t('offer.locked')}</p>
        </div>
      )}

      <details open={open} className="group">
        <summary className="cursor-pointer text-sm font-semibold text-slate-600 dark:text-slate-300">{t('offer.history')} ({offers.length})</summary>
        <ol className="mt-3 space-y-2">
          {offers.map((o) => (
            <li key={o.id} className={`flex items-center gap-3 rounded-2xl p-3 text-sm ${o.status === 'active' ? 'bg-brand-50 dark:bg-brand-900/30' : 'bg-slate-50 dark:bg-white/5'}`}>
              {o.author_role === 'patient' ? <ArrowUp className="h-4 w-4 text-sky-600" aria-hidden /> : <ArrowDown className="h-4 w-4 text-violet-600" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{o.author_id === myId ? t('offer.you') : t(`role.${o.author_role}`)} · {formatTND(o.amount, lang)}</p>
                <p className="text-xs text-slate-500">{fmtDate(o.created_at, { day: 'numeric', month: 'short' })} {fmtTime(o.created_at)}{o.note ? ` · “${o.note}”` : ''}</p>
              </div>
              <span className={`badge ${o.status === 'accepted' ? 'bg-emerald-100 text-emerald-800' : o.status === 'active' ? 'bg-brand-100 text-brand-800' : o.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-600'}`}>{t(`offer.status.${o.status}`)}</span>
            </li>
          ))}
        </ol>
      </details>
    </section>
  )
}

/** Rule-based "AI assistance card": generated from preferences the patient CHOSE to share. Never a diagnosis. */
export function A11yAssistanceCard({ prefs, requirements, communication }: { prefs: AccessibilityPreferences | null; requirements: string[]; communication: string }) {
  const { t } = useI18n()
  const modes = [...new Set([...(prefs?.modes ?? []), ...requirements])]
  const tips = modes.map((m) => `tip.${m}`).filter((k) => t(k) !== k)
  return (
    <section className="card overflow-hidden" aria-labelledby="a11y-card">
      <div className="flex items-center gap-2 bg-gradient-to-r from-violet-600 to-brand-600 p-4 text-white">
        <Sparkles className="h-5 w-5" aria-hidden />
        <h2 id="a11y-card" className="font-bold">{t('a11ycard.title')}</h2>
      </div>
      <div className="space-y-3 p-5">
        {!prefs && !requirements.length ? (
          <p className="text-sm text-slate-500">{t('a11ycard.none')}</p>
        ) : (
          <>
            <p className="text-sm"><span className="font-semibold">{t('book.comm_method')}:</span> {t(`comm.${communication}`)}</p>
            <div className="flex flex-wrap gap-1.5">{modes.map((m) => <span key={m} className="badge bg-violet-50 px-2.5 py-1 text-violet-800 dark:bg-violet-900/30 dark:text-violet-100">{t(`mode.${m}`)}</span>)}</div>
            {tips.length > 0 && <ul className="list-inside list-disc space-y-1 text-sm">{tips.map((k) => <li key={k}>{t(k)}</li>)}</ul>}
            {prefs?.notes && <blockquote className="rounded-2xl border-s-4 border-violet-500 bg-violet-50 p-3 text-sm italic dark:bg-violet-900/20">“{prefs.notes}”</blockquote>}
          </>
        )}
        <p className="text-xs text-slate-500">{t('a11ycard.disclaimer')}</p>
      </div>
    </section>
  )
}

export function PaymentPanel({ booking, payment, nurse }: { booking: Booking; payment: Payment | null; nurse: Profile | null }) {
  const { t, lang, fmtDate } = useI18n()
  const { busy, run } = useAction()
  const [method, setMethod] = useState<'cash' | 'online'>('cash')
  const [card, setCard] = useState('')
  if (payment)
    return (
      <section className="card p-5" aria-labelledby="receipt">
        <div className="flex items-center justify-between">
          <h2 id="receipt" className="font-bold">{t('pay.receipt')}</h2>
          <button className="btn btn-ghost h-10 w-10 !px-0" aria-label={t('pay.print')} onClick={() => window.print()}><Printer className="h-5 w-5" aria-hidden /></button>
        </div>
        <dl className="mt-3 space-y-1.5 text-sm">
          {[
            [t('pay.receipt_no'), payment.receipt_no],
            [t('booking.reference'), booking.reference],
            [t('role.nurse'), nurse?.full_name ?? ''],
            [t('pay.date'), fmtDate(payment.created_at)],
            [t('pay.method'), t(`pay.${payment.method}`)],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
          <div className="flex justify-between border-t border-dashed border-slate-300 pt-2 text-base font-extrabold dark:border-white/20"><dt>{t('book.total')}</dt><dd>{formatTND(payment.amount, lang)}</dd></div>
        </dl>
        {payment.simulated && <p className="mt-3 rounded-xl bg-amber-50 p-2 text-center text-xs font-semibold text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{t('pay.simulated')}</p>}
      </section>
    )
  return (
    <section className="card space-y-4 p-5" aria-labelledby="pay">
      <h2 id="pay" className="font-bold">{t('pay.title')}</h2>
      <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-4 dark:bg-white/5">
        <span>{t('offer.agreed')}</span>
        <span className="text-2xl font-extrabold">{formatTND(booking.agreed_price, lang)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t('pay.method')}>
        {(['cash', 'online'] as const).map((m) => (
          <button key={m} role="radio" aria-checked={method === m} onClick={() => setMethod(m)} className={`flex flex-col items-center gap-1 rounded-2xl border-2 p-3 font-semibold ${method === m ? 'border-brand-600 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-200 dark:border-white/10'}`}>
            {m === 'cash' ? <Banknote className="h-6 w-6 text-brand-600" aria-hidden /> : <CreditCard className="h-6 w-6 text-brand-600" aria-hidden />}
            {t(`pay.${m}`)}
          </button>
        ))}
      </div>
      {method === 'online' && (
        <Field label={t('pay.card_demo')} hint={t('pay.card_hint')}>
          <input className="input" inputMode="numeric" placeholder="4242 4242 4242 4242" value={card} onChange={(e) => setCard(e.target.value)} />
        </Field>
      )}
      <button className="btn btn-primary w-full py-3.5" disabled={busy || (method === 'online' && card.replace(/\s/g, '').length < 12)} onClick={() => run(() => backend.rpc('pay_booking', { booking_id: booking.id, method }), t('pay.done'))}>
        {busy && <Spinner />} {method === 'cash' ? t('pay.confirm_cash') : t('pay.pay', { v: formatTND(booking.agreed_price, lang) })}
      </button>
      <p className="text-center text-xs text-slate-500">{t('pay.simulated')}</p>
    </section>
  )
}

export function ReviewForm({ booking, role, existing }: { booking: Booking; role: 'patient' | 'nurse'; existing: boolean }) {
  const { t } = useI18n()
  const { busy, run } = useAction()
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [criteria, setCriteria] = useState<Record<string, number>>({ communication: 5, coordination: 5, respect: 5 })
  if (existing) return <section className="card flex items-center gap-3 p-5 text-emerald-700 dark:text-emerald-300"><CircleCheck className="h-6 w-6" aria-hidden /> <p className="font-semibold">{t('review.thanks')}</p></section>
  return (
    <section className="card space-y-4 p-5" aria-labelledby="rv">
      <h2 id="rv" className="font-bold">{role === 'patient' ? t('review.rate_nurse') : t('review.rate_patient')}</h2>
      <StarInput value={rating} onChange={setRating} label={t('review.overall')} />
      {role === 'nurse' && (
        <div className="space-y-2">
          {Object.keys(criteria).map((c) => (
            <label key={c} className="flex items-center justify-between gap-3 text-sm">
              <span>{t(`review.crit.${c}`)}</span>
              <select className="input !w-24 !min-h-10 !py-1" value={criteria[c]} onChange={(e) => setCriteria({ ...criteria, [c]: +e.target.value })}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
          ))}
          <p className="rounded-2xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{t('review.nurse_rules')}</p>
        </div>
      )}
      <Field label={t('review.comment')}>
        <textarea className="input min-h-20" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <button className="btn btn-primary w-full" disabled={busy || !rating} onClick={() => run(() => backend.rpc('submit_review', { booking_id: booking.id, rating, comment, criteria: role === 'nurse' ? criteria : {} }), t('review.sent'))}>
        {busy && <Spinner />} {t('review.submit')}
      </button>
      {role === 'nurse' && <p className="text-xs text-slate-500">{t('review.private')}</p>}
    </section>
  )
}
