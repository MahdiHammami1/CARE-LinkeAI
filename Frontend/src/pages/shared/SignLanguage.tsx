import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, BookOpen, Camera, CameraOff, Check, CircleStop, Hand, Info, LayoutGrid, Mic, MicOff, RotateCcw, Search, Send, Type, Volume2, Wifi, WifiOff } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { DemoBadge, ErrorState, Field, Loading, PageHeader, Spinner, useAction, useToast } from '../../components/ui'
import { SignVideoPlayer, ValidationBadge } from '../../components/SignVideoPlayer'
import { getSettings, getVocabulary, logAi, useLive } from '../../lib/api'
import { aiConfigured, aiHealth, predictSign, simulatedPrediction, speak, speechRecognitionSupported, startBrowserRecognition, transcribe, translateToSigns, type SignPrediction, type TranslationResult } from '../../lib/ai'
import { backend } from '../../lib/backend'
import type { SignVocabulary } from '../../lib/types'

type Mode = 'sign' | 'speech' | 'dict'

export default function SignLanguage({ role }: { role: 'patient' | 'nurse' }) {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<Mode>((params.get('mode') as Mode) || (role === 'nurse' ? 'speech' : 'sign'))
  const conversation = params.get('conversation')
  const [signKind, setSignKind] = useState<'word' | 'phrase'>('phrase')
  const { data, loading, error } = useLive(async () => ({ vocab: await getVocabulary(), settings: await getSettings() }), [], ['sign_language_vocabulary', 'app_settings'])
  const [health, setHealth] = useState<{ ok: boolean; model_version?: string; speech_model?: boolean } | null>(null)
  useEffect(() => {
    // re-check while the page is open, so it switches out of demo mode as soon as the AI service comes back (and vice versa)
    let alive = true
    const check = () => aiHealth().then((h) => alive && setHealth(h))
    check()
    const i = setInterval(check, 15000)
    window.addEventListener('focus', check)
    return () => {
      alive = false
      clearInterval(i)
      window.removeEventListener('focus', check)
    }
  }, [])

  return (
    <div>
      <PageHeader title={t('sign.title')} subtitle={t('sign.subtitle')} back />
      <div className="space-y-4 px-4 pb-6">
        <div className={`flex items-start gap-2 rounded-2xl p-3 text-sm ${health?.ok ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100' : 'bg-amber-50 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100'}`} role="status">
          {health?.ok ? <Wifi className="h-5 w-5 shrink-0" aria-hidden /> : <WifiOff className="h-5 w-5 shrink-0" aria-hidden />}
          <p>{health?.ok ? t('ai.connected', { v: health.model_version ?? '' }) : aiConfigured() ? t('ai.unreachable') : t('ai.demo_mode')}</p>
        </div>
        <div className="grid grid-cols-3 rounded-2xl bg-white p-1 shadow-sm dark:bg-navy-800" role="tablist">
          {([['sign', Hand], ['speech', Mic], ['dict', BookOpen]] as const).map(([k, I]) => (
            <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`flex min-h-12 flex-col items-center justify-center rounded-xl text-xs font-semibold ${mode === k ? 'bg-brand-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}>
              <I className="h-5 w-5" aria-hidden /> {t(`sign.mode_${k}`)}
            </button>
          ))}
        </div>
        {loading && !data && <Loading />}
        {error && <ErrorState message={error} />}
        {data && mode === 'sign' && (
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-200/70 p-1 dark:bg-white/5" role="radiogroup" aria-label={t('sign.mode_sign')}>
            {(['word', 'phrase'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={signKind === k} onClick={() => setSignKind(k)} className={`min-h-10 rounded-xl text-sm font-semibold ${signKind === k ? 'bg-white text-brand-700 shadow-sm dark:bg-navy-800 dark:text-brand-200' : 'text-slate-600 dark:text-slate-300'}`}>
                {t(`sign.kind_${k}`)}
              </button>
            ))}
          </div>
        )}
        {data && mode === 'sign' && signKind === 'word' && <SignToText vocab={data.vocab} threshold={data.settings.ai_confidence_threshold} conversation={conversation} role={role} live={!!health?.ok} />}
        {data && mode === 'sign' && signKind === 'phrase' && <SignToPhrase threshold={data.settings.ai_confidence_threshold} conversation={conversation} role={role} live={!!health?.ok} />}
        {data && mode === 'speech' && <SpeechToSign vocab={data.vocab} live={!!health?.ok} serverStt={!!health?.ok && !!health?.speech_model} conversation={conversation} role={role} />}
        {data && mode === 'dict' && <Dictionary vocab={data.vocab} />}
        <p className="flex gap-2 rounded-2xl bg-slate-200/60 p-3 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300"><Info className="h-4 w-4 shrink-0" aria-hidden /> {t('sign.disclaimer')}</p>
      </div>
    </div>
  )
}

function SendResult({ text, conversation, role, kind }: { text: string; conversation: string | null; role: string; kind: 'sign' | 'text' }) {
  const { t } = useI18n()
  const nav = useNavigate()
  const { busy, run } = useAction()
  if (!conversation) return <p className="text-center text-xs text-slate-500">{t('sign.open_from_chat')}</p>
  return (
    <button className="btn btn-primary w-full py-3.5" disabled={busy || !text.trim()} onClick={() => run(async () => { await backend.rpc('send_message', { conversation_id: conversation, body: text.trim(), kind, ai_assisted: true }); nav(`/${role}/messages/${conversation}`) }, t('sign.sent'))}>
      {busy ? <Spinner /> : <Send className="h-5 w-5 rtl:-scale-x-100" aria-hidden />} {t('sign.send_confirmed')}
    </button>
  )
}

function SignToText({ vocab, threshold, conversation, role, live }: { vocab: SignVocabulary[]; threshold: number; conversation: string | null; role: string; live: boolean }) {
  const { t, lang, sign } = useI18n()
  const { userId } = useAuth()
  const toast = useToast()
  const videoEl = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [recording, setRecording] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [clip, setClip] = useState<Blob | null>(null)
  const [busy, setBusy] = useState(false)
  const [pred, setPred] = useState<SignPrediction | null>(null)
  const [text, setText] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [demoPick, setDemoPick] = useState(false)

  useEffect(() => () => stream?.getTracks().forEach((tr) => tr.stop()), [stream])
  useEffect(() => {
    if (videoEl.current && stream) videoEl.current.srcObject = stream
  }, [stream])

  const startCamera = async () => {
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false }))
    } catch {
      toast('error', t('sign.camera_denied'))
    }
  }
  const stopCamera = () => {
    stream?.getTracks().forEach((tr) => tr.stop())
    setStream(null)
  }
  const record = () => {
    if (!stream) return
    reset()
    const rec = new MediaRecorder(stream)
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => chunks.push(e.data)
    rec.onstop = () => {
      setRecording(false)
      const blob = new Blob(chunks, { type: 'video/webm' })
      setClip(blob)
      analyze(blob)
    }
    setRecording(true)
    rec.start()
    let n = 4
    setCountdown(n)
    const i = setInterval(() => {
      n -= 1
      setCountdown(n)
      if (n <= 0) {
        clearInterval(i)
        rec.stop()
      }
    }, 1000)
  }
  const analyze = async (blob: Blob) => {
    if (!live) {
      setDemoPick(true) // explicit demo mode: user picks the example — never presented as recognition
      return
    }
    setBusy(true)
    try {
      const p = await predictSign(blob, lang)
      if (p) {
        setPred(p)
        setText(p.text)
        logAi(userId!, 'sign_to_text', false, p.confidence, p.confidence >= threshold)
      }
    } catch (e) {
      toast('error', (e as Error).message)
      setDemoPick(true)
    } finally {
      setBusy(false)
      setClip(null) // recording is discarded immediately (never stored)
    }
  }
  const pickDemo = (v: SignVocabulary | 'unclear') => {
    setDemoPick(false)
    setClip(null)
    const p: SignPrediction = v === 'unclear' ? { demo: true, expression_key: null, text: '', confidence: 0.38, alternatives: vocab.slice(0, 3).map((x) => ({ key: x.key, text: sign(x), confidence: 0.2 })), model_version: 'demo-simulation' } : simulatedPrediction(v, lang)
    setPred(p)
    setText(p.text)
    logAi(userId!, 'sign_to_text', true, p.confidence, p.confidence >= threshold)
  }
  const reset = () => {
    setPred(null)
    setText('')
    setConfirmed(false)
    setDemoPick(false)
    setClip(null)
  }
  const low = pred && pred.confidence < threshold

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="relative grid aspect-[4/3] place-items-center bg-navy-900 text-white">
          {stream ? <video ref={videoEl} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" aria-label={t('sign.camera_preview')} /> : (
            <div className="p-6 text-center"><Camera className="mx-auto h-12 w-12 text-slate-400" aria-hidden /><p className="mt-2 text-sm text-slate-300">{t('sign.camera_hint')}</p></div>
          )}
          {recording && <span className="absolute start-3 top-3 flex items-center gap-2 rounded-full bg-rose-600 px-3 py-1 text-sm font-bold" aria-live="assertive"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" /> REC {countdown}s</span>}
          {busy && <div className="absolute inset-0 grid place-items-center bg-navy-900/70"><Spinner className="h-10 w-10" /></div>}
        </div>
        <div className="grid grid-cols-2 gap-2 p-3">
          {stream ? (
            <>
              <button className="btn btn-outline" onClick={stopCamera}><CameraOff className="h-5 w-5" aria-hidden /> {t('sign.camera_off')}</button>
              <button className="btn btn-primary" onClick={record} disabled={recording || busy}>{recording ? <CircleStop className="h-5 w-5" aria-hidden /> : <Hand className="h-5 w-5" aria-hidden />} {recording ? t('sign.recording') : t('sign.record')}</button>
            </>
          ) : (
            <button className="btn btn-primary col-span-2 py-3.5" onClick={startCamera}><Camera className="h-5 w-5" aria-hidden /> {t('sign.camera_on')}</button>
          )}
        </div>
        <p className="px-4 pb-3 text-xs text-slate-500">{t('sign.privacy')}</p>
      </div>

      {(demoPick || (!stream && !pred)) && !live && (
        <section className="card space-y-3 border-2 border-dashed border-amber-400 p-4">
          <div className="flex items-center justify-between gap-2"><h3 className="font-bold">{t('sign.demo_pick_title')}</h3><DemoBadge /></div>
          <p className="text-sm text-slate-600 dark:text-slate-300">{clip || demoPick ? t('sign.demo_pick_text') : t('sign.demo_pick_text_nocam')}</p>
          <div className="grid grid-cols-3 gap-2">
            {vocab.map((v) => (
              <button key={v.key} onClick={() => pickDemo(v)} className="flex flex-col items-center gap-1 rounded-2xl bg-slate-50 p-2 hover:bg-brand-50 dark:bg-white/5">
                <span className="text-2xl" aria-hidden>{v.pictogram}</span><span className="text-xs font-semibold">{sign(v)}</span>
              </button>
            ))}
            <button onClick={() => pickDemo('unclear')} className="flex flex-col items-center gap-1 rounded-2xl bg-rose-50 p-2 text-rose-800 dark:bg-rose-900/20 dark:text-rose-200">
              <span className="text-2xl" aria-hidden>❓</span><span className="text-xs font-semibold">{t('sign.demo_unclear')}</span>
            </button>
          </div>
        </section>
      )}

      {pred && (
        <section className="card space-y-4 p-5" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold">{t('sign.result')}</h3>
            {pred.demo ? <DemoBadge text={t('sign.simulated')} /> : <span className="badge bg-brand-100 text-brand-800">{pred.model_version}</span>}
          </div>
          <div>
            <div className="mb-1 flex justify-between text-sm"><span>{pred.demo ? t('sign.confidence_sim') : t('sign.confidence')}</span><span className="font-bold">{Math.round(pred.confidence * 100)}%</span></div>
            <div className="h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10" role="progressbar" aria-valuenow={Math.round(pred.confidence * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className={`h-full rounded-full ${low ? 'bg-rose-500' : 'bg-brand-600'}`} style={{ width: `${pred.confidence * 100}%` }} />
            </div>
            <p className="mt-1 text-xs text-slate-500">{t('sign.threshold', { n: Math.round(threshold * 100) })}</p>
          </div>
          {low ? (
            <div role="alert" className="space-y-3 rounded-2xl bg-rose-50 p-4 text-rose-900 dark:bg-rose-900/20 dark:text-rose-100">
              <p className="flex items-center gap-2 font-bold"><AlertTriangle className="h-5 w-5" aria-hidden /> {t('sign.low_title')}</p>
              <p className="text-sm">{t('sign.low_text')}</p>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn btn-outline" onClick={reset}><RotateCcw className="h-4 w-4" aria-hidden /> {t('sign.repeat')}</button>
                <a className="btn btn-outline" href={conversation ? `/${role}/messages/${conversation}` : `/${role}/messages`}><LayoutGrid className="h-4 w-4" aria-hidden /> {t('sign.use_alt')}</a>
              </div>
            </div>
          ) : (
            <>
              <Field label={t('sign.review_correct')}>
                <input className="input text-xl font-bold" value={text} onChange={(e) => { setText(e.target.value); setConfirmed(false) }} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn btn-outline" onClick={() => speak(text, lang)} disabled={!text}><Volume2 className="h-5 w-5" aria-hidden /> {t('sign.speak')}</button>
                <button className={`btn ${confirmed ? 'btn-secondary' : 'btn-outline'}`} aria-pressed={confirmed} onClick={() => setConfirmed(true)} disabled={!text}><Check className="h-5 w-5" aria-hidden /> {confirmed ? t('sign.confirmed') : t('sign.confirm')}</button>
              </div>
              {confirmed && <SendResult text={text} conversation={conversation} role={role} kind="sign" />}
              <button className="btn btn-ghost w-full" onClick={reset}><RotateCcw className="h-4 w-4" aria-hidden /> {t('sign.new')}</button>
            </>
          )}
        </section>
      )}
    </div>
  )
}

// ---------- Sentence mode ----------
// The TunSL model recognises one isolated sign per clip (it averages every frame of the video).
// To build a sentence, the recording is cut into fixed segments (one sign each), every segment is
// analysed on its own and the recognised words are joined in order. The result is always reviewed
// and confirmed by the user before it can be sent.
const SEGMENT_MS = 2000
const MAX_SEGMENTS = 12

type Segment = { n: number; status: 'pending' | 'done' | 'error'; pred: SignPrediction | null; pick: string | null; removed: boolean }

function composeSentence(words: string[]) {
  // vocabulary labels start with a capital letter: only the first word of the sentence keeps it
  const s = words.map((w, i) => (i ? w.charAt(0).toLowerCase() + w.slice(1) : w)).join(' ').replace(/\s+/g, ' ').trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?؟]$/.test(s) ? '' : '.') : ''
}

function SignToPhrase({ threshold, conversation, role, live }: { threshold: number; conversation: string | null; role: string; live: boolean }) {
  const { t, lang } = useI18n()
  const { userId } = useAuth()
  const toast = useToast()
  const videoEl = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [running, setRunning] = useState(false)
  const [segments, setSegments] = useState<Segment[]>([])
  const [tick, setTick] = useState(0) // progress inside the current segment (0..1), drives the rhythm bar
  const [text, setText] = useState('')
  const [edited, setEdited] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const stopRef = useRef(false)
  const recRef = useRef<MediaRecorder | null>(null)

  useEffect(() => () => stream?.getTracks().forEach((tr) => tr.stop()), [stream])
  useEffect(() => {
    if (videoEl.current && stream) videoEl.current.srcObject = stream
  }, [stream])
  useEffect(() => () => {
    stopRef.current = true
    if (recRef.current?.state === 'recording') recRef.current.stop()
  }, [])

  const startCamera = async () => {
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false }))
    } catch {
      toast('error', t('sign.camera_denied'))
    }
  }
  const stopCamera = () => {
    stopRef.current = true
    stream?.getTracks().forEach((tr) => tr.stop())
    setStream(null)
  }

  const update = (n: number, patch: Partial<Segment>) => setSegments((all) => all.map((s) => (s.n === n ? { ...s, ...patch } : s)))

  const analyze = async (n: number, blob: Blob) => {
    try {
      const p = await predictSign(blob, lang)
      update(n, { status: 'done', pred: p && p.expression_key ? p : null })
      if (p?.expression_key) logAi(userId!, 'sign_to_text', false, p.confidence, p.confidence >= threshold)
    } catch {
      update(n, { status: 'error', pred: null })
    }
  }

  // each segment gets its own MediaRecorder so every clip is a complete, standalone video file
  const recordSegment = (n: number) => {
    if (!stream || stopRef.current || n > MAX_SEGMENTS) return finish()
    const rec = new MediaRecorder(stream)
    recRef.current = rec
    const chunks: Blob[] = []
    const started = Date.now()
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.onstop = () => {
      clearInterval(timer)
      // a very short final segment (stopped right after it began) carries no full sign
      if (Date.now() - started > SEGMENT_MS * 0.4) {
        setSegments((all) => [...all, { n, status: 'pending', pred: null, pick: null, removed: false }])
        void analyze(n, new Blob(chunks, { type: 'video/webm' }))
      }
      recordSegment(n + 1)
    }
    const timer = setInterval(() => setTick(Math.min(1, (Date.now() - started) / SEGMENT_MS)), 100)
    rec.start()
    setTimeout(() => rec.state === 'recording' && rec.stop(), SEGMENT_MS)
  }
  const start = () => {
    reset()
    stopRef.current = false
    setRunning(true)
    recordSegment(1)
  }
  const stop = () => {
    stopRef.current = true
    if (recRef.current?.state === 'recording') recRef.current.stop()
  }
  const finish = () => {
    setRunning(false)
    setTick(0)
    recRef.current = null
  }
  const reset = () => {
    setSegments([])
    setText('')
    setEdited(false)
    setConfirmed(false)
  }

  // words kept for the sentence: confident predictions, or a choice made by the user for an uncertain one;
  // the same sign held across two segments is counted once
  const words: string[] = []
  let lastKey: string | null = null
  for (const s of segments) {
    if (s.removed || s.status !== 'done' || !s.pred) continue
    const key = s.pick ?? (s.pred.confidence >= threshold ? s.pred.expression_key : null)
    if (!key || key === lastKey) continue
    lastKey = key
    words.push(key === s.pred.expression_key ? s.pred.text : (s.pred.alternatives.find((a) => a.key === key)?.text ?? key))
  }
  const proposal = composeSentence(words)
  const pending = segments.some((s) => s.status === 'pending')
  useEffect(() => {
    if (!edited) setText(proposal)
  }, [proposal]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!live) return <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">{t('sign.phrase_needs_model')}</p>

  return (
    <div className="space-y-4">
      <div className="card overflow-hidden">
        <div className="relative grid aspect-[4/3] place-items-center bg-navy-900 text-white">
          {stream ? <video ref={videoEl} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" aria-label={t('sign.camera_preview')} /> : (
            <div className="p-6 text-center"><Camera className="mx-auto h-12 w-12 text-slate-400" aria-hidden /><p className="mt-2 text-sm text-slate-300">{t('sign.camera_hint')}</p></div>
          )}
          {running && (
            <>
              <span className="absolute start-3 top-3 flex items-center gap-2 rounded-full bg-rose-600 px-3 py-1 text-sm font-bold" aria-live="polite">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" /> {t('sign.phrase_sign_n', { n: segments.length + 1 })}
              </span>
              <div className="absolute inset-x-0 bottom-0 h-2 bg-white/20"><div className="h-full bg-brand-500 transition-[width] duration-100" style={{ width: `${tick * 100}%` }} /></div>
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 p-3">
          {stream ? (
            <>
              <button className="btn btn-outline" onClick={stopCamera} disabled={running}><CameraOff className="h-5 w-5" aria-hidden /> {t('sign.camera_off')}</button>
              {running
                ? <button className="btn btn-secondary" onClick={stop}><CircleStop className="h-5 w-5" aria-hidden /> {t('sign.phrase_stop')}</button>
                : <button className="btn btn-primary" onClick={start}><Hand className="h-5 w-5" aria-hidden /> {t('sign.phrase_start')}</button>}
            </>
          ) : (
            <button className="btn btn-primary col-span-2 py-3.5" onClick={startCamera}><Camera className="h-5 w-5" aria-hidden /> {t('sign.camera_on')}</button>
          )}
        </div>
        <p className="px-4 text-xs text-slate-600 dark:text-slate-300">{t('sign.phrase_help')}</p>
        <p className="px-4 pb-3 pt-1 text-xs text-slate-500">{t('sign.privacy')}</p>
      </div>

      {segments.length > 0 && (
        <section className="card space-y-3 p-5" aria-live="polite">
          <h3 className="font-bold">{t('sign.phrase_words')}</h3>
          <ol className="flex flex-wrap gap-2">
            {segments.map((s) => {
              const sure = s.pred && s.pred.confidence >= threshold
              return (
                <li key={s.n} className={`rounded-2xl border p-2 text-sm ${s.removed ? 'opacity-40 line-through' : ''} ${sure || s.pick ? 'border-brand-300 bg-brand-50 dark:bg-brand-900/30' : 'border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5'}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">{s.n}.</span>
                    {s.status === 'pending' ? <Spinner className="h-4 w-4" /> : s.pred ? (
                      <span className="font-semibold">{s.pick ? (s.pick === s.pred.expression_key ? s.pred.text : s.pred.alternatives.find((a) => a.key === s.pick)?.text) : s.pred.text} <span className="text-xs font-normal text-slate-500">{Math.round(s.pred.confidence * 100)}%</span></span>
                    ) : <span className="text-slate-500">{s.status === 'error' ? '⚠' : t('sign.phrase_none')}</span>}
                    {s.status === 'done' && s.pred && (
                      <button className="text-slate-400 hover:text-rose-600" aria-label={t('sign.remove_word')} onClick={() => update(s.n, { removed: !s.removed })}>×</button>
                    )}
                  </div>
                  {s.status === 'done' && s.pred && !sure && !s.pick && !s.removed && (
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span className="text-xs text-slate-500">{t('sign.phrase_uncertain')}</span>
                      {[{ key: s.pred.expression_key!, text: s.pred.text }, ...s.pred.alternatives].map((a) => (
                        <button key={a.key} className="rounded-full bg-white px-2 py-0.5 text-xs font-medium shadow-sm hover:ring-2 hover:ring-brand-500 dark:bg-navy-800" onClick={() => update(s.n, { pick: a.key })}>{a.text}</button>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {!running && segments.length > 0 && !pending && (
        <section className="card space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold">{t('sign.phrase_result')}</h3>
            <span className="badge bg-brand-100 text-brand-800">{t('sign.threshold', { n: Math.round(threshold * 100) })}</span>
          </div>
          {!proposal && !edited ? <p role="alert" className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-900/20 dark:text-rose-100">{t('sign.phrase_empty')}</p> : null}
          <Field label={t('sign.review_correct')}>
            <textarea className="input min-h-20 text-lg font-bold" value={text} onChange={(e) => { setText(e.target.value); setEdited(true); setConfirmed(false) }} />
          </Field>
          <p className="text-xs text-slate-500">{t('sign.phrase_note')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn btn-outline" onClick={() => speak(text, lang)} disabled={!text.trim()}><Volume2 className="h-5 w-5" aria-hidden /> {t('sign.speak')}</button>
            <button className={`btn ${confirmed ? 'btn-secondary' : 'btn-outline'}`} aria-pressed={confirmed} onClick={() => setConfirmed(true)} disabled={!text.trim()}><Check className="h-5 w-5" aria-hidden /> {confirmed ? t('sign.confirmed') : t('sign.confirm')}</button>
          </div>
          {confirmed && <SendResult text={text} conversation={conversation} role={role} kind="sign" />}
          <button className="btn btn-ghost w-full" onClick={reset}><RotateCcw className="h-4 w-4" aria-hidden /> {t('sign.new_phrase')}</button>
        </section>
      )}
    </div>
  )
}

function SpeechToSign({ vocab, live, serverStt, conversation, role }: { vocab: SignVocabulary[]; live: boolean; serverStt: boolean; conversation: string | null; role: string }) {
  const { t, lang, sign } = useI18n()
  const { userId } = useAuth()
  const toast = useToast()
  const [listening, setListening] = useState(false)
  const [text, setText] = useState('')
  const [result, setResult] = useState<TranslationResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [big, setBig] = useState(false)
  const stopRef = useRef<() => void>(() => {})
  const recRef = useRef<MediaRecorder | null>(null)

  const listen = async () => {
    if (listening) {
      stopRef.current()
      recRef.current?.stop()
      return
    }
    setResult(null)
    if (serverStt) {
      // server-side transcription (only when the AI service reports a speech model; otherwise the browser's)
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        const rec = new MediaRecorder(stream)
        const chunks: Blob[] = []
        rec.ondataavailable = (e) => chunks.push(e.data)
        rec.onstop = async () => {
          stream.getTracks().forEach((tr) => tr.stop())
          setListening(false)
          setBusy(true)
          try {
            const r = await transcribe(new Blob(chunks, { type: 'audio/webm' }), lang)
            if (r) setText(r.text)
            logAi(userId!, 'transcribe', false, null, !!r?.text)
          } catch (e) {
            toast('error', (e as Error).message)
          } finally {
            setBusy(false)
          }
        }
        recRef.current = rec
        rec.start()
        setListening(true)
        setTimeout(() => rec.state === 'recording' && rec.stop(), 15000)
      } catch {
        toast('error', t('msg.mic_denied'))
      }
      return
    }
    if (!speechRecognitionSupported()) return toast('error', t('ai.stt_unsupported'))
    setListening(true)
    stopRef.current = startBrowserRecognition(lang, (tx) => setText(tx), (err) => {
      setListening(false)
      if (err && err !== 'no-speech' && err !== 'aborted') {
        const code = err === 'service-not-allowed' ? 'not-allowed' : err
        const known = ['not-allowed', 'audio-capture', 'network', 'language-not-supported'].includes(code)
        toast('error', known ? t(`ai.stt_err_${code}`) : `${t('ai.stt_error')} (${err})`)
      }
      logAi(userId!, 'transcribe', true, null, !err)
    })
  }

  const translate = async () => {
    if (!text.trim()) return
    setBusy(true)
    const r = await translateToSigns(text, vocab)
    setResult(r)
    setBusy(false)
    logAi(userId!, 'speech_to_sign', r.demo, null, r.matched.length > 0)
  }

  const matched = (result?.matched ?? []).map((m) => vocab.find((v) => v.key === m.key)).filter(Boolean) as SignVocabulary[]

  return (
    <div className="space-y-4">
      <section className="card space-y-4 p-5">
        <button onClick={listen} className={`mx-auto grid h-24 w-24 place-items-center rounded-full text-white shadow-xl ${listening ? 'animate-pulse bg-rose-600' : 'bg-brand-600'}`} aria-label={listening ? t('sign.stop_listening') : t('sign.start_listening')} aria-pressed={listening}>
          {listening ? <MicOff className="h-10 w-10" aria-hidden /> : <Mic className="h-10 w-10" aria-hidden />}
        </button>
        <p className="text-center text-sm text-slate-500">{listening ? t('msg.listening') : t('sign.speak_hint')}</p>
        <Field label={t('sign.transcript')} hint={t('sign.transcript_hint')}>
          <textarea className="input min-h-20 text-lg" value={text} onChange={(e) => { setText(e.target.value); setResult(null) }} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn btn-outline" onClick={() => setBig(true)} disabled={!text}><Type className="h-5 w-5" aria-hidden /> {t('sign.show_big')}</button>
          <button className="btn btn-primary" onClick={translate} disabled={busy || !text.trim()}>{busy ? <Spinner /> : <Hand className="h-5 w-5" aria-hidden />} {t('sign.to_signs')}</button>
        </div>
        {!live && <p className="text-xs text-slate-500">{t('sign.local_matching')}</p>}
      </section>

      {result && (
        <section className="space-y-3" aria-live="polite">
          {matched.length > 0 && (
            <>
              <h3 className="font-bold">{t('sign.matched', { n: matched.length })}</h3>
              {matched.map((v) => <SignVideoPlayer key={v.key} entry={v} autoPlay />)}
            </>
          )}
          {result.unsupported.length > 0 && (
            <div role="alert" className="space-y-2 rounded-3xl bg-amber-50 p-4 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
              <p className="flex items-center gap-2 font-bold"><AlertTriangle className="h-5 w-5" aria-hidden /> {t('sign.unsupported_title')}</p>
              <p className="text-sm">{t('sign.unsupported_text')} <span className="font-semibold">{result.unsupported.join(', ')}</span></p>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn btn-outline" onClick={() => setBig(true)}><Type className="h-4 w-4" aria-hidden /> {t('sign.show_big')}</button>
                {conversation ? <SendResult text={text} conversation={conversation} role={role} kind="text" /> : <a className="btn btn-outline" href={`/${role}/messages`}>{t('sign.use_text_chat')}</a>}
              </div>
            </div>
          )}
          {matched.length === 0 && result.unsupported.length === 0 && <p className="text-sm text-slate-500">{t('sign.nothing')}</p>}
        </section>
      )}

      {big && (
        <div className="fixed inset-0 z-[1100] flex flex-col bg-white p-6 dark:bg-navy-950" role="dialog" aria-modal="true" aria-label={t('sign.show_big')}>
          <p className="flex flex-1 items-center justify-center text-center text-4xl font-extrabold leading-snug sm:text-6xl">{text}</p>
          <div className="flex flex-wrap justify-center gap-3 pb-4 text-4xl" aria-hidden>{matched.map((v) => <span key={v.key} title={sign(v)}>{v.pictogram}</span>)}</div>
          <button className="btn btn-primary py-4 text-lg" onClick={() => setBig(false)}>{t('common.close')}</button>
        </div>
      )}
    </div>
  )
}

function Dictionary({ vocab }: { vocab: SignVocabulary[] }) {
  const { t, sign } = useI18n()
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const cats = [...new Set(vocab.map((v) => v.category))]
  const list = vocab.filter((v) => (!cat || v.category === cat) && (!q || [v.label_fr, v.label_en, v.label_ar, ...v.keywords].some((s) => s.toLowerCase().includes(q.toLowerCase()))))
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-2xl bg-white px-3 shadow-sm dark:bg-navy-800" role="search">
        <Search className="h-5 w-5 text-slate-400" aria-hidden />
        <label htmlFor="dq" className="sr-only">{t('sign.dict_search')}</label>
        <input id="dq" className="min-h-12 flex-1 bg-transparent outline-none" placeholder={t('sign.dict_search')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        <button className="chip shrink-0" aria-pressed={!cat} onClick={() => setCat('')}>{t('common.all')}</button>
        {cats.map((c) => <button key={c} className="chip shrink-0" aria-pressed={cat === c} onClick={() => setCat(c)}>{t(`sign.cat.${c}`)}</button>)}
      </div>
      <p className="text-xs text-slate-500">{t('sign.dict_info')}</p>
      <ul className="space-y-2">
        {list.map((v) => (
          <li key={v.id} className="card overflow-hidden">
            <button className="flex w-full items-center gap-3 p-4 text-start" aria-expanded={open === v.id} onClick={() => setOpen(open === v.id ? null : v.id)}>
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-50 text-2xl dark:bg-white/5" aria-hidden>{v.pictogram}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{sign(v)}</span>
                <span className="block truncate text-xs text-slate-500">{v.language} · {v.description}</span>
              </span>
              <ValidationBadge status={v.validation_status} />
            </button>
            {open === v.id && <div className="px-4 pb-4"><SignVideoPlayer entry={v} /></div>}
          </li>
        ))}
      </ul>
      {!list.length && <p className="py-6 text-center text-sm text-slate-500">{t('search.no_results')}</p>}
    </div>
  )
}
