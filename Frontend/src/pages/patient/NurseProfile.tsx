import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Award, BriefcaseMedical, Clock, Ear, Flag, Languages, MapPin, MessageCircle, Sparkles } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Avatar, DynIcon, ErrorState, Loading, PageHeader, Stars, VerifiedBadge, useAction } from '../../components/ui'
import { ReportModal } from '../../components/ReportModal'
import { usePatientMatching } from '../../lib/usePatientMatching'
import { backend } from '../../lib/backend'
import { useLive } from '../../lib/api'
import { formatTND } from '../../lib/pricing'
import type { Conversation } from '../../lib/types'

export function AvailabilityGrid({ slots }: { slots: { weekday: number; start_time: string; end_time: string }[] }) {
  const { t } = useI18n()
  const order = [1, 2, 3, 4, 5, 6, 0]
  return (
    <ul className="grid grid-cols-7 gap-1 text-center text-xs">
      {order.map((d) => {
        const s = slots.filter((x) => x.weekday === d)
        return (
          <li key={d} className={`rounded-xl p-1.5 ${s.length ? 'bg-brand-50 text-brand-900 dark:bg-brand-900/40 dark:text-brand-100' : 'bg-slate-100 text-slate-400 dark:bg-white/5'}`}>
            <span className="block font-bold">{t(`day.${d}`)}</span>
            {s.length ? s.map((x, i) => <span key={i} className="block text-[10px] leading-tight">{x.start_time}<br />{x.end_time}</span>) : <span className="block text-[10px]">—</span>}
          </li>
        )
      })}
    </ul>
  )
}

export default function NurseProfilePage() {
  const { id } = useParams()
  const { t, svc, lang, fmtDate } = useI18n()
  const { userId } = useAuth()
  const nav = useNavigate()
  const { data, loading, error, reload } = usePatientMatching()
  const [report, setReport] = useState(false)
  const { busy, run } = useAction()
  const { data: reviews } = useLive(async () => {
    const r = (await backend.select('reviews', { eq: { target_id: id!, direction: 'patient_to_nurse' }, order: { column: 'created_at', ascending: false } })).slice(0, 10)
    const authors = r.length ? await backend.select('profiles', { in: { id: r.map((x) => x.author_id) } }) : []
    return r.map((x) => ({ ...x, author: authors.find((a) => a.id === x.author_id)?.full_name.split(' ')[0] ?? '—' }))
  }, [id], ['reviews'])

  if (loading && !data) return <Loading />
  if (error) return <ErrorState message={error} onRetry={reload} />
  const n = data?.nurses.find((x) => x.nurse.id === id)
  if (!n) return <><PageHeader title={t('nurse.profile')} back /><div className="px-4"><ErrorState message={t('nurse.not_found')} /></div></>

  const contact = () =>
    run(async () => {
      const c = await backend.rpc<Conversation>('get_or_create_conversation', { nurse_id: n.nurse.id, patient_id: userId })
      nav(`/patient/messages/${c.id}`)
    })

  return (
    <div>
      <PageHeader title={t('nurse.profile')} back />
      <div className="space-y-4 px-4">
        <div className="card p-5 text-center">
          <div className="mx-auto w-fit">
            <Avatar profile={n.profile} size={96} />
          </div>
          <h2 className="mt-3 text-2xl font-extrabold">{n.profile.full_name}</h2>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            <VerifiedBadge status={n.nurse.verification_status} />
            <Stars value={n.nurse.rating_avg} count={n.nurse.rating_count} size={16} />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-2xl bg-slate-50 p-2 dark:bg-white/5">
              <BriefcaseMedical className="mx-auto h-5 w-5 text-brand-600" aria-hidden />
              <p className="font-bold">{n.nurse.years_experience} {t('nurse.years_short')}</p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-2 dark:bg-white/5">
              <MapPin className="mx-auto h-5 w-5 text-brand-600" aria-hidden />
              <p className="font-bold">{n.distanceKm?.toFixed(1)} km</p>
            </div>
            <div className="rounded-2xl bg-slate-50 p-2 dark:bg-white/5">
              <Clock className="mx-auto h-5 w-5 text-brand-600" aria-hidden />
              <p className="font-bold">~{n.etaMin} min</p>
            </div>
          </div>
          <p className={`mt-3 text-sm font-semibold ${n.availableNow ? 'text-emerald-600' : 'text-slate-500'}`}>{n.availableNow ? t('nurse.available_now') : t('nurse.unavailable_now')}</p>
        </div>

        {n.match?.eligible && (
          <div className="card border-s-4 border-brand-500 p-4">
            <p className="flex items-center gap-2 font-bold"><Sparkles className="h-5 w-5 text-brand-600" aria-hidden /> {t('match.score', { n: n.match.score })}</p>
            <ul className="mt-2 list-inside list-disc text-sm text-slate-600 dark:text-slate-300">
              {n.match.reasons.map((r) => <li key={r}>{t(r)}</li>)}
            </ul>
          </div>
        )}

        <section className="card p-5">
          <h3 className="mb-2 font-bold">{t('nurse.bio')}</h3>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{n.nurse.bio}</p>
        </section>

        <section className="card p-5">
          <h3 className="mb-3 font-bold">{t('nurse.services_prices')}</h3>
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {n.specialties.map((s) => {
              const service = data!.services.find((x) => x.id === s)
              return (
                <li key={s} className="flex items-center gap-3 py-2.5">
                  <DynIcon name={service?.icon ?? 'Plus'} className="h-5 w-5 text-brand-600" />
                  <span className="flex-1 text-sm font-medium">{svc(service)}</span>
                  <span className="font-bold">{formatTND(n.nurse.prices[s] ?? service?.avg_price, lang)}</span>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-xs text-slate-500">{t('nurse.indicative_prices')}</p>
        </section>

        <section className="card p-5">
          <h3 className="mb-3 flex items-center gap-2 font-bold"><Award className="h-5 w-5 text-brand-600" aria-hidden /> {t('nurse.qualifications')}</h3>
          <ul className="list-inside list-disc space-y-1 text-sm">{n.nurse.qualifications.map((q) => <li key={q}>{q}</li>)}</ul>
        </section>

        <section className="card p-5">
          <h3 className="mb-3 flex items-center gap-2 font-bold"><Ear className="h-5 w-5 text-brand-600" aria-hidden /> {t('nurse.a11y_comm')}</h3>
          <div className="flex flex-wrap gap-2">
            {n.nurse.accessibility_skills.map((s) => <span key={s} className="badge bg-brand-50 px-3 py-1 text-brand-800 dark:bg-brand-900/40 dark:text-brand-100">{t(`skill.${s}`)}</span>)}
            {n.nurse.communication_methods.map((s) => <span key={s} className="badge bg-violet-50 px-3 py-1 text-violet-800 dark:bg-violet-900/40 dark:text-violet-100">{t(`comm.${s}`)}</span>)}
            {!n.nurse.accessibility_skills.length && <span className="text-sm text-slate-500">—</span>}
          </div>
          <p className="mt-3 flex items-center gap-2 text-sm"><Languages className="h-4 w-4" aria-hidden /> {n.nurse.languages.map((l) => t(`lang.${l}`)).join(', ')}</p>
        </section>

        <section className="card p-5">
          <h3 className="mb-3 font-bold">{t('nurse.availability')}</h3>
          <AvailabilityGrid slots={n.availability} />
        </section>

        <section className="card p-5">
          <h3 className="mb-3 font-bold">{t('nurse.reviews')} ({n.nurse.rating_count})</h3>
          {!reviews?.length ? (
            <p className="text-sm text-slate-500">{t('nurse.no_reviews')}</p>
          ) : (
            <ul className="space-y-3">
              {reviews.map((r) => (
                <li key={r.id} className="rounded-2xl bg-slate-50 p-3 dark:bg-white/5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold">{r.author}</span>
                    <span aria-label={`${r.rating}/5`}>{'★'.repeat(r.rating)}<span className="text-slate-300">{'★'.repeat(5 - r.rating)}</span></span>
                  </div>
                  {r.comment && <p className="mt-1 text-sm">{r.comment}</p>}
                  <p className="mt-1 text-xs text-slate-500">{fmtDate(r.created_at, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <button className="btn btn-ghost w-full text-rose-600" onClick={() => setReport(true)}>
          <Flag className="h-4 w-4" aria-hidden /> {t('report.a_problem')}
        </button>
      </div>

      <div className="sticky bottom-20 z-10 mt-4 flex gap-3 bg-gradient-to-t from-slate-100 via-slate-100 px-4 pb-4 pt-6 dark:from-navy-950 dark:via-navy-950">
        <button className="btn btn-outline h-14 w-14 !px-0" onClick={contact} disabled={busy} aria-label={t('nurse.contact')}>
          <MessageCircle className="h-6 w-6" aria-hidden />
        </button>
        <Link to={`/patient/book/${n.nurse.id}`} className={`btn btn-primary h-14 flex-1 text-base ${n.nurse.verification_status !== 'verified' ? 'pointer-events-none opacity-50' : ''}`} aria-disabled={n.nurse.verification_status !== 'verified'}>
          {t('nurse.book_now')}
        </Link>
      </div>
      <ReportModal open={report} onClose={() => setReport(false)} targetUserId={n.nurse.id} />
    </div>
  )
}
