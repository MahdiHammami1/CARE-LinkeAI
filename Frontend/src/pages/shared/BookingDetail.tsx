import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Ban, CalendarClock, Car, CircleCheck, Clock, ExternalLink, FileText, Flag, Hand, MapPin, MessageCircle, Navigation, Phone, PlayCircle, Stethoscope, Radio } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { Avatar, ErrorState, Loading, PageHeader, Spinner, StatusBadge, Stars, useAction } from '../../components/ui'
import { MapView, type MapMarker } from '../../components/MapView'
import { A11yAssistanceCard, NegotiationPanel, PaymentPanel, ReviewForm, StatusTimeline } from '../../components/booking'
import { ReportModal } from '../../components/ReportModal'
import { bookingServiceLabel, canSeeLiveLocation, getBookingDetail, getSettings, useLive } from '../../lib/api'
import { backend } from '../../lib/backend'
import { estimateBooking, formatTND } from '../../lib/pricing'
import { distanceKm, etaMinutes, interpolate } from '../../lib/geo'
import type { BookingStatus, Conversation } from '../../lib/types'

const NEXT_ACTION: Partial<Record<BookingStatus, { next: BookingStatus; label: string; icon: typeof Car }>> = {
  confirmed: { next: 'on_the_way', label: 'mission.start_journey', icon: Car },
  on_the_way: { next: 'arrived', label: 'mission.arrived', icon: MapPin },
  arrived: { next: 'in_progress', label: 'mission.start_care', icon: PlayCircle },
  in_progress: { next: 'completed', label: 'mission.complete', icon: CircleCheck },
}

export default function BookingDetailPage({ role }: { role: 'patient' | 'nurse' }) {
  const { id } = useParams()
  const { t, svc, lang, fmtDate } = useI18n()
  const { userId } = useAuth()
  const nav = useNavigate()
  const { busy, run } = useAction()
  const [report, setReport] = useState(false)
  const { data, loading, error, reload } = useLive(
    async () => {
      const d = await getBookingDetail(id!)
      const settings = await getSettings()
      return d ? { ...d, settings } : null
    },
    [id],
    ['bookings', 'booking_offers', 'booking_status_history', 'nurse_locations', 'payments', 'reviews'],
  )

  const b = data?.booking
  const est = useMemo(() => (data && data.services.length && data.nurse ? estimateBooking(data.services, data.nurse, distanceKm(data.booking.lat, data.booking.lng, data.nurse.base_lat, data.nurse.base_lng), data.settings) : null), [data])

  useNurseLocationSharing(role === 'nurse' && !!b && b.location_consent && b.status === 'on_the_way', b?.id, data?.nurse ? [data.nurse.base_lat, data.nurse.base_lng] : null, b ? [b.lat, b.lng] : null, data?.history.find((h) => h.status === 'on_the_way')?.created_at)

  if (loading && !data) return <Loading />
  if (error) return <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
  if (!data || !b) return <div className="p-4"><ErrorState message={t('booking.not_found')} /></div>

  const other = role === 'patient' ? data.nurseProfile : data.patientProfile
  const openChat = () =>
    run(async () => {
      const c = data.conversation ?? (await backend.rpc<Conversation>('get_or_create_conversation', { patient_id: b.patient_id, nurse_id: b.nurse_id, booking_id: b.id }))
      nav(`/${role}/messages/${c.id}`)
    })
  const negotiating = b.status === 'pending' || b.status === 'negotiating'
  const action = role === 'nurse' ? NEXT_ACTION[b.status] : undefined
  const live = canSeeLiveLocation(b) ? data.location : null
  const liveEta = live ? etaMinutes(distanceKm(live.lat, live.lng, b.lat, b.lng)) - 5 : null
  const myReview = data.reviews.find((r) => r.author_id === userId)
  const cancellable = (role === 'patient' ? ['pending', 'negotiating', 'confirmed', 'on_the_way'] : ['confirmed']).includes(b.status)

  const markers: MapMarker[] = [{ id: 'dest', pos: [b.lat, b.lng], kind: 'patient', label: t('book.address') }]
  if (live) markers.push({ id: 'nurse', pos: [live.lat, live.lng], kind: 'nurse-live', label: data.nurseProfile?.full_name })
  else if (role === 'nurse' && data.nurse) markers.push({ id: 'base', pos: [data.nurse.base_lat, data.nurse.base_lng], kind: 'nurse', initials: '⌂' })

  return (
    <div>
      <PageHeader title={bookingServiceLabel(b, data.services, svc)} subtitle={`${b.reference} · ${fmtDate(b.created_at, { day: 'numeric', month: 'short' })}`} back actions={<StatusBadge status={b.status} />} />
      <div className="space-y-4 px-4 pb-6">
        {/* Live tracking */}
        {['on_the_way', 'arrived'].includes(b.status) && (
          <section className="card overflow-hidden" aria-labelledby="track">
            <div className="flex items-center justify-between gap-2 p-4">
              <h2 id="track" className="flex items-center gap-2 font-bold"><Radio className="h-5 w-5 animate-pulse text-brand-600" aria-hidden /> {b.status === 'arrived' ? t('track.arrived') : t('track.on_the_way')}</h2>
              {liveEta != null && b.status === 'on_the_way' && <span className="rounded-full bg-brand-600 px-3 py-1 text-sm font-bold text-white" aria-live="polite">~{Math.max(1, liveEta)} min</span>}
            </div>
            {b.location_consent ? (
              <MapView label={t('track.map')} height={240} markers={markers} route={live ? [[live.lat, live.lng], [b.lat, b.lng]] : undefined} />
            ) : (
              <p className="px-4 pb-4 text-sm text-slate-500">{t('track.no_consent')}</p>
            )}
            {role === 'nurse' && b.status === 'on_the_way' && b.location_consent && <p className="p-3 text-xs text-slate-500">{t('track.sharing_info')}</p>}
          </section>
        )}

        {/* Other party */}
        <section className="card flex items-center gap-3 p-4">
          <Avatar profile={other} size={56} />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-500">{role === 'patient' ? t('role.nurse') : t('role.patient')}</p>
            <p className="truncate font-bold">{other?.full_name}</p>
            {role === 'patient' && data.nurse && <Stars value={data.nurse.rating_avg} count={data.nurse.rating_count} />}
          </div>
          {!negotiating && b.status !== 'cancelled' && other?.phone && (
            <a href={`tel:${other.phone.replace(/\s/g, '')}`} className="btn btn-outline h-12 w-12 !px-0" aria-label={t('booking.call')}><Phone className="h-5 w-5" aria-hidden /></a>
          )}
          <button className="btn btn-secondary h-12 w-12 !px-0" aria-label={t('booking.message')} onClick={openChat} disabled={busy}><MessageCircle className="h-5 w-5" aria-hidden /></button>
        </section>

        {/* Nurse mission actions */}
        {action && (
          <section className="card space-y-3 p-5">
            <h2 className="font-bold">{t('mission.actions')}</h2>
            <button className="btn btn-primary w-full py-4 text-base" disabled={busy} onClick={() => run(() => backend.rpc('update_booking_status', { booking_id: b.id, status: action.next }), t('mission.updated'))}>
              {busy ? <Spinner /> : <action.icon className="h-5 w-5" aria-hidden />} {t(action.label)}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <a className="btn btn-outline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${data.nurse?.base_lat}%2C${data.nurse?.base_lng}%3B${b.lat}%2C${b.lng}`}>
                <Navigation className="h-4 w-4" aria-hidden /> {t('mission.navigate')} <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
              <Link to="/nurse/sign-language" className="btn btn-secondary"><Hand className="h-4 w-4" aria-hidden /> {t('home.sign_ai')}</Link>
            </div>
          </section>
        )}

        {role === 'nurse' && !negotiating && b.status !== 'cancelled' && b.status !== 'rejected' && b.status !== 'expired' && (
          <A11yAssistanceCard prefs={data.patientPrefs} requirements={b.accessibility_requirements} communication={b.communication_method} />
        )}

        {/* Negotiation */}
        {(negotiating || data.offers.length > 0) && est && (
          <NegotiationPanel booking={b} offers={data.offers} myId={userId!} role={role} min={est.min} max={est.max} onMessage={openChat} />
        )}

        {/* Completion → payment → review */}
        {role === 'patient' && b.status === 'completed' && !b.patient_confirmed_at && (
          <section className="card space-y-3 p-5">
            <h2 className="font-bold">{t('complete.title')}</h2>
            <p className="text-sm text-slate-500">{t('complete.text')}</p>
            <button className="btn btn-primary w-full py-3.5" disabled={busy} onClick={() => run(() => backend.rpc('confirm_completion', { booking_id: b.id }), t('complete.done'))}>
              <CircleCheck className="h-5 w-5" aria-hidden /> {t('complete.confirm')}
            </button>
          </section>
        )}
        {role === 'patient' && b.status === 'completed' && b.patient_confirmed_at && <PaymentPanel booking={b} payment={data.payment} nurse={data.nurseProfile} />}
        {role === 'nurse' && data.payment && <PaymentPanel booking={b} payment={data.payment} nurse={data.nurseProfile} />}
        {role === 'nurse' && b.status === 'completed' && !data.payment && <p className="card p-4 text-sm text-slate-500">{b.patient_confirmed_at ? t('complete.awaiting_payment') : t('complete.awaiting_patient')}</p>}
        {b.status === 'completed' && (role === 'nurse' || data.payment) && <ReviewForm booking={b} role={role} existing={!!myReview} />}

        {/* Details */}
        <section className="card space-y-3 p-5 text-sm">
          <h2 className="text-base font-bold">{t('booking.details')}</h2>
          <p className="flex gap-2"><CalendarClock className="h-5 w-5 shrink-0 text-brand-600" aria-hidden /> {b.is_immediate ? t('book.immediate') : fmtDate(b.scheduled_at)}</p>
          <p className="flex gap-2"><MapPin className="h-5 w-5 shrink-0 text-brand-600" aria-hidden /> {b.address}</p>
          {role === 'patient' && data.nurse && !['completed', 'cancelled'].includes(b.status) && <p className="flex gap-2"><Clock className="h-5 w-5 shrink-0 text-brand-600" aria-hidden /> {t('booking.eta', { n: etaMinutes(distanceKm(b.lat, b.lng, data.nurse.base_lat, data.nurse.base_lng)) })}</p>}
          <p className="flex gap-2"><Stethoscope className="h-5 w-5 shrink-0 text-brand-600" aria-hidden /> {b.description}</p>
          {b.instructions && <p className="rounded-2xl bg-slate-50 p-3 dark:bg-white/5"><span className="font-semibold">{t('book.instructions')}:</span> {b.instructions}</p>}
          {b.accessibility_requirements.length > 0 && <div className="flex flex-wrap gap-1.5">{b.accessibility_requirements.map((m) => <span key={m} className="badge bg-violet-50 px-2.5 py-1 text-violet-800 dark:bg-violet-900/30 dark:text-violet-100">{t(`mode.${m}`)}</span>)}</div>}
          <p><span className="font-semibold">{t('book.comm_method')}:</span> {t(`comm.${b.communication_method}`)}</p>
          {b.attachments.length > 0 && (
            <ul className="space-y-1">
              {b.attachments.map((a, i) => (
                <li key={i}><a href={a.url} target="_blank" rel="noreferrer" download={a.name} className="flex items-center gap-2 text-brand-700 underline dark:text-brand-300"><FileText className="h-4 w-4" aria-hidden /> {a.name}</a></li>
              ))}
            </ul>
          )}
          <div className="flex justify-between border-t border-slate-100 pt-3 dark:border-white/5"><span>{b.agreed_price != null ? t('offer.agreed') : t('offer.current')}</span><span className="font-extrabold">{formatTND(b.agreed_price ?? b.current_price, lang)}</span></div>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 font-bold">{t('booking.timeline')}</h2>
          <StatusTimeline booking={b} history={data.history} />
        </section>

        <div className="grid grid-cols-2 gap-2">
          {cancellable ? (
            <button className="btn btn-outline text-rose-600" disabled={busy} onClick={() => confirm(t('booking.cancel_confirm')) && run(() => backend.rpc('cancel_booking', { booking_id: b.id, reason: '' }), t('booking.cancelled_toast'))}>
              <Ban className="h-4 w-4" aria-hidden /> {t('booking.cancel')}
            </button>
          ) : <span />}
          <button className="btn btn-ghost text-rose-600" onClick={() => setReport(true)}><Flag className="h-4 w-4" aria-hidden /> {t('report.a_problem')}</button>
        </div>
      </div>
      <ReportModal open={report} onClose={() => setReport(false)} bookingId={b.id} targetUserId={other?.id} />
    </div>
  )
}

/**
 * While the nurse is on the way (and the patient consented), publish the nurse position.
 * Uses real GPS when permitted; otherwise a clearly-labelled simulated route (demo).
 */
function useNurseLocationSharing(active: boolean, bookingId: string | undefined, from: [number, number] | null, to: [number, number] | null, startedAt: string | undefined) {
  const gps = useRef<[number, number] | null>(null)
  useEffect(() => {
    if (!active || !bookingId || !from || !to) return
    let watch: number | undefined
    if ('geolocation' in navigator && backend.mode !== 'demo')
      watch = navigator.geolocation.watchPosition((p) => (gps.current = [p.coords.latitude, p.coords.longitude]), () => {}, { enableHighAccuracy: true })
    const start = startedAt ? new Date(startedAt).getTime() : Date.now()
    const tick = () => {
      // demo: the simulated journey takes ~90 seconds
      const pos = gps.current ?? interpolate(from, to, Math.min(0.97, (Date.now() - start) / 90000))
      backend.rpc('update_nurse_location', { booking_id: bookingId, lat: pos[0], lng: pos[1] }).catch(() => {})
    }
    tick()
    const i = setInterval(tick, 4000)
    return () => {
      clearInterval(i)
      if (watch != null) navigator.geolocation.clearWatch(watch)
    }
  }, [active, bookingId, from?.[0], from?.[1], to?.[0], to?.[1], startedAt]) // eslint-disable-line react-hooks/exhaustive-deps
}
