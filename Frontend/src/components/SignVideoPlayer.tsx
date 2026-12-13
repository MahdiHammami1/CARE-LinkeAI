import { useRef, useState } from 'react'
import { Maximize, RotateCcw, ShieldCheck, ShieldQuestion } from 'lucide-react'
import { useI18n } from '../context/I18n'
import type { SignVocabulary } from '../lib/types'

export function ValidationBadge({ status }: { status: SignVocabulary['validation_status'] }) {
  const { t } = useI18n()
  return status === 'validated' ? (
    <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"><ShieldCheck className="h-3.5 w-3.5" aria-hidden /> {t('sign.validated')}</span>
  ) : (
    <span className="badge bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"><ShieldQuestion className="h-3.5 w-3.5" aria-hidden /> {t(`sign.${status}`)}</span>
  )
}

/** Plays a validated Tunisian Sign Language video, with replay, speed and full-screen controls. */
export function SignVideoPlayer({ entry, autoPlay }: { entry: SignVocabulary; autoPlay?: boolean }) {
  const { t, sign } = useI18n()
  const video = useRef<HTMLVideoElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [speed, setSpeed] = useState(1)
  const [replayKey, setReplayKey] = useState(0)
  const replay = () => {
    if (video.current) {
      video.current.currentTime = 0
      video.current.play()
    }
    setReplayKey((k) => k + 1)
  }
  const setRate = (r: number) => {
    setSpeed(r)
    if (video.current) video.current.playbackRate = r
  }
  const full = () => box.current?.requestFullscreen?.()
  return (
    <figure className="overflow-hidden rounded-3xl bg-navy-900 text-white">
      <div ref={box} className="relative grid aspect-video place-items-center bg-navy-900">
        {entry.video_url ? (
          <video ref={video} src={entry.video_url} autoPlay={autoPlay} muted playsInline loop={false} className="h-full w-full object-contain" aria-label={t('sign.video_of', { label: sign(entry) })} onLoadedMetadata={() => video.current && (video.current.playbackRate = speed)} />
        ) : entry.image_url ? (
          <div key={replayKey} className="relative flex h-full w-full items-center justify-center bg-white">
            <img src={entry.image_url} alt={t('sign.photo_of', { label: sign(entry) })} className="h-full w-auto animate-pop object-contain" style={{ animationDuration: `${0.6 / speed}s` }} />
            <span className="absolute bottom-2 start-2 rounded-full bg-amber-400 px-3 py-0.5 text-xs font-bold text-amber-950">{t('sign.reference_photo')}</span>
            <span className="absolute bottom-2 end-2 rounded bg-black/50 px-1.5 text-[10px] text-white">© TunSL dataset · CC BY 4.0</span>
          </div>
        ) : (
          <div key={replayKey} className="flex flex-col items-center gap-2 p-4 text-center" role="img" aria-label={t('sign.placeholder_of', { label: sign(entry) })}>
            <span className="animate-pop text-7xl" style={{ animationDuration: `${0.6 / speed}s` }} aria-hidden>{entry.pictogram}</span>
            <span className="text-2xl font-extrabold">{sign(entry)}</span>
            <span className="rounded-full bg-amber-400 px-3 py-0.5 text-xs font-bold text-amber-950">{t('sign.no_video')}</span>
          </div>
        )}
      </div>
      <figcaption className="flex items-center gap-2 p-2">
        <button className="btn btn-ghost h-10 w-10 !px-0 text-white hover:bg-white/10" aria-label={t('sign.replay')} onClick={replay}><RotateCcw className="h-5 w-5" aria-hidden /></button>
        <div className="flex gap-1" role="group" aria-label={t('sign.speed')}>
          {[0.5, 0.75, 1].map((r) => (
            <button key={r} aria-pressed={speed === r} onClick={() => setRate(r)} className={`h-9 rounded-xl px-2.5 text-xs font-bold ${speed === r ? 'bg-brand-500 text-white' : 'text-slate-300 hover:bg-white/10'}`}>{r}×</button>
          ))}
        </div>
        <span className="flex-1 truncate text-end text-sm font-semibold">{sign(entry)}</span>
        <button className="btn btn-ghost h-10 w-10 !px-0 text-white hover:bg-white/10" aria-label={t('sign.fullscreen')} onClick={full}><Maximize className="h-5 w-5" aria-hidden /></button>
      </figcaption>
    </figure>
  )
}
