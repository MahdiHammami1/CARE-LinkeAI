import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Check, CheckCheck, FileText, Flag, Hand, ImagePlus, LayoutGrid, Mic, MicOff, Paperclip, Send, Sparkles, Square, Type, Volume2, X, AudioLines,
} from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { usePrefs } from '../../context/Prefs'
import { Avatar, ErrorState, Loading, Spinner, useAction, useToast } from '../../components/ui'
import { ReportModal } from '../../components/ReportModal'
import { backend } from '../../lib/backend'
import { useLive } from '../../lib/api'
import { speak, speechRecognitionSupported, startBrowserRecognition } from '../../lib/ai'
import { PICTOS, assistedSentence, pictoText, simplify } from '../../lib/pictograms'
import type { Attachment, Message } from '../../lib/types'

export default function Chat({ role }: { role: 'patient' | 'nurse' }) {
  const { id } = useParams()
  const { t, lang, fmtTime, fmtDate } = useI18n()
  const { userId, profile } = useAuth()
  const { has } = usePrefs()
  const nav = useNavigate()
  const toast = useToast()
  const { busy, run } = useAction()
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<{ body: string; kind: Message['kind']; source: string } | null>(null)
  const [pictoOpen, setPictoOpen] = useState(has('pictograms'))
  const [pictoSeq, setPictoSeq] = useState<string[]>([])
  const [simple, setSimple] = useState(has('simplified_ui'))
  const [listening, setListening] = useState(false)
  const [recording, setRecording] = useState<MediaRecorder | null>(null)
  const [typing, setTyping] = useState(false)
  const [report, setReport] = useState(false)
  const stopRec = useRef<() => void>(() => {})
  const bottom = useRef<HTMLDivElement>(null)
  const lastTyping = useRef(0)

  const { data, loading, error, reload } = useLive(
    async () => {
      const conv = await backend.get('conversations', id!)
      if (!conv) throw new Error(t('msg.not_found'))
      if (conv.patient_id !== userId && conv.nurse_id !== userId) throw new Error(t('msg.forbidden'))
      const [messages, other, booking] = await Promise.all([
        backend.select('messages', { eq: { conversation_id: id! }, order: { column: 'created_at' } }),
        backend.get('profiles', conv.patient_id === userId ? conv.nurse_id : conv.patient_id),
        conv.booking_id ? backend.get('bookings', conv.booking_id) : Promise.resolve(null),
      ])
      return { conv, messages, other, booking }
    },
    [id, userId],
    ['messages', 'conversations'],
  )

  const unreadCount = data?.messages.filter((m) => m.sender_id !== userId && !m.read_at).length ?? 0
  useEffect(() => {
    if (unreadCount > 0) backend.rpc('mark_read', { conversation_id: id }).catch(() => {})
  }, [unreadCount, id])
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: has('reduced_motion') ? 'auto' : 'smooth' })
  }, [data?.messages.length, typing, has])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const off = backend.onBroadcast(`typing:${id}`, (_e, p) => {
      if (p.user === userId) return
      setTyping(true)
      clearTimeout(timer)
      timer = setTimeout(() => setTyping(false), 3000)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [id, userId])

  const onType = (v: string) => {
    setText(v)
    if (Date.now() - lastTyping.current > 1500) {
      lastTyping.current = Date.now()
      backend.broadcast(`typing:${id}`, 'typing', { user: userId })
    }
  }

  const send = async (body: string, kind: Message['kind'] = 'text', attachment: Attachment | null = null, ai_assisted = false) => {
    await run(() => backend.rpc('send_message', { conversation_id: id, body, kind, attachment, ai_assisted }))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    send(text.trim())
    setText('')
  }

  const attach = async (f: File, kind: 'image' | 'document') => {
    await run(async () => {
      const url = await backend.upload('chat-attachments', `${id}/${Date.now()}-${f.name}`, f)
      await backend.rpc('send_message', { conversation_id: id, body: '', kind, attachment: { name: f.name, url, type: f.type, size: f.size } })
    })
  }

  const toggleVoice = async () => {
    if (recording) {
      recording.stop()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop())
        setRecording(null)
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' })
        await run(async () => {
          const url = await backend.upload('chat-attachments', `${id}/voice-${Date.now()}.webm`, blob)
          await backend.rpc('send_message', { conversation_id: id, body: '', kind: 'voice', attachment: { name: 'voice.webm', url, type: blob.type, size: blob.size } })
        })
      }
      rec.start()
      setRecording(rec)
      setTimeout(() => rec.state === 'recording' && rec.stop(), 60000)
    } catch {
      toast('error', t('msg.mic_denied'))
    }
  }

  const toggleDictation = () => {
    if (listening) {
      stopRec.current()
      return
    }
    if (!speechRecognitionSupported()) return toast('error', t('ai.stt_unsupported'))
    setListening(true)
    let final = ''
    stopRec.current = startBrowserRecognition(
      lang,
      (tx) => (final = tx),
      (err) => {
        setListening(false)
        if (err && err !== 'no-speech' && err !== 'aborted') toast('error', t('ai.stt_error'))
        if (final.trim()) setDraft({ body: final.trim(), kind: 'text', source: t('msg.src_stt') })
      },
    )
  }

  if (loading && !data) return <Loading />
  if (error) return <div className="p-4"><ErrorState message={error} onRetry={reload} /></div>
  if (!data) return null

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-2 py-2 pt-[max(env(safe-area-inset-top),0.5rem)] dark:border-white/5 dark:bg-navy-900">
        <button aria-label={t('common.back')} className="btn btn-ghost h-11 w-11 !px-0" onClick={() => nav(`/${role}/messages`)}><ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden /></button>
        <Avatar profile={data.other} size={40} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{data.other?.full_name}</p>
          {data.booking ? (
            <Link to={role === 'patient' ? `/patient/bookings/${data.booking.id}` : `/nurse/missions/${data.booking.id}`} className="block truncate text-xs font-semibold text-brand-600">{t('msg.booking_ref', { ref: data.booking.reference })}</Link>
          ) : <p className="text-xs text-slate-500">{t(`role.${role === 'patient' ? 'nurse' : 'patient'}`)}</p>}
        </div>
        <button aria-pressed={simple} aria-label={t('msg.simplified')} className={`btn h-11 w-11 !px-0 ${simple ? 'btn-secondary' : 'btn-ghost'}`} onClick={() => setSimple(!simple)}><Type className="h-5 w-5" aria-hidden /></button>
        <button aria-label={t('report.conversation')} className="btn btn-ghost h-11 w-11 !px-0 text-rose-600" onClick={() => setReport(true)}><Flag className="h-5 w-5" aria-hidden /></button>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto bg-slate-100 px-3 py-4 dark:bg-navy-950" role="log" aria-live="polite" aria-label={t('nav.messages')}>
        {data.messages.length === 0 && <p className="py-10 text-center text-sm text-slate-500">{t('msg.start')}</p>}
        {data.messages.map((m, i) => {
          const mine = m.sender_id === userId
          const showDay = i === 0 || new Date(data.messages[i - 1].created_at).toDateString() !== new Date(m.created_at).toDateString()
          return (
            <div key={m.id}>
              {showDay && <p className="my-3 text-center text-xs font-semibold text-slate-500">{fmtDate(m.created_at, { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
              <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[82%] rounded-3xl px-4 py-2.5 shadow-sm ${mine ? 'rounded-ee-md bg-brand-600 text-white' : 'rounded-es-md bg-white dark:bg-navy-800'} ${simple ? 'text-lg leading-relaxed' : ''}`}>
                  {(m.kind === 'sign' || m.ai_assisted) && (
                    <p className={`mb-1 flex items-center gap-1 text-[11px] font-semibold ${mine ? 'text-brand-100' : 'text-violet-600 dark:text-violet-300'}`}>
                      {m.kind === 'sign' ? <Hand className="h-3 w-3" aria-hidden /> : <Sparkles className="h-3 w-3" aria-hidden />} {m.kind === 'sign' ? t('msg.via_sign') : m.kind === 'pictogram' ? t('msg.via_picto') : t('msg.ai_assisted')}
                    </p>
                  )}
                  {m.kind === 'image' && m.attachment && <a href={m.attachment.url} target="_blank" rel="noreferrer"><img src={m.attachment.url} alt={m.attachment.name} className="max-h-60 rounded-2xl" /></a>}
                  {m.kind === 'document' && m.attachment && <a href={m.attachment.url} download={m.attachment.name} target="_blank" rel="noreferrer" className="flex items-center gap-2 underline"><FileText className="h-5 w-5" aria-hidden /> {m.attachment.name}</a>}
                  {m.kind === 'voice' && m.attachment && <audio controls src={m.attachment.url} className="max-w-full" aria-label={t('msg.kind.voice')} />}
                  {m.body && (simple ? <ul className="space-y-1">{simplify(m.body).map((s, k) => <li key={k}>• {s}</li>)}</ul> : <p className="whitespace-pre-wrap break-words">{m.body}</p>)}
                  <div className={`mt-1 flex items-center justify-end gap-1.5 text-[11px] ${mine ? 'text-brand-100' : 'text-slate-500'}`}>
                    {m.body && (
                      <button aria-label={t('msg.read_aloud')} onClick={() => speak(m.body, lang)} className="rounded p-0.5 hover:bg-black/10"><Volume2 className="h-3.5 w-3.5" aria-hidden /></button>
                    )}
                    <span>{fmtTime(m.created_at)}</span>
                    {mine && (m.read_at ? <CheckCheck className="h-4 w-4 text-sky-200" aria-label={t('msg.read')} /> : <Check className="h-4 w-4" aria-label={t('msg.sent')} />)}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
        {typing && (
          <div className="flex items-center gap-2 text-sm text-slate-500" aria-live="polite">
            <span className="flex gap-1 rounded-full bg-white px-3 py-2 dark:bg-navy-800"><span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" /><span className="h-2 w-2 animate-bounce rounded-full bg-slate-400 [animation-delay:.15s]" /><span className="h-2 w-2 animate-bounce rounded-full bg-slate-400 [animation-delay:.3s]" /></span>
            {t('msg.typing', { name: data.other?.full_name.split(' ')[0] ?? '' })}
          </div>
        )}
        <div ref={bottom} />
      </div>

      {/* AI-assisted draft must be reviewed before sending */}
      {draft && (
        <div className="border-t border-violet-200 bg-violet-50 p-3 dark:border-violet-500/20 dark:bg-violet-950/40" role="region" aria-label={t('msg.review_title')}>
          <p className="mb-2 flex items-center gap-1 text-xs font-bold text-violet-800 dark:text-violet-200"><Sparkles className="h-3.5 w-3.5" aria-hidden /> {t('msg.review_title')} · {draft.source}</p>
          <textarea className="input min-h-16" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} aria-label={t('msg.review_title')} />
          <div className="mt-2 grid grid-cols-3 gap-2">
            <button className="btn btn-ghost" onClick={() => setDraft(null)}><X className="h-4 w-4" aria-hidden /> {t('common.cancel')}</button>
            <button className="btn btn-outline" onClick={() => speak(draft.body, lang)}><Volume2 className="h-4 w-4" aria-hidden /> {t('msg.listen')}</button>
            <button className="btn btn-primary" disabled={busy || !draft.body.trim()} onClick={async () => { await send(draft.body.trim(), draft.kind, null, true); setDraft(null); setPictoSeq([]) }}>
              <Check className="h-4 w-4" aria-hidden /> {t('msg.confirm_send')}
            </button>
          </div>
        </div>
      )}

      {pictoOpen && !draft && (
        <div className="max-h-[40vh] overflow-y-auto border-t border-slate-200 bg-white p-3 dark:border-white/5 dark:bg-navy-900">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-bold">{t('msg.pictograms')}</p>
            <div className="flex gap-2">
              {pictoSeq.length > 0 && <button className="btn btn-ghost !min-h-9 text-xs" onClick={() => setPictoSeq([])}>{t('common.clear')}</button>}
              <button className="btn btn-secondary !min-h-9 text-xs" disabled={!pictoSeq.length} onClick={() => setDraft({ body: assistedSentence(pictoSeq, lang), kind: 'pictogram', source: t('msg.src_picto') })}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> {t('msg.make_sentence')}
              </button>
            </div>
          </div>
          {pictoSeq.length > 0 && <p className="mb-2 rounded-xl bg-slate-50 p-2 text-2xl dark:bg-white/5" aria-label={assistedSentence(pictoSeq, lang)}>{pictoSeq.map((k) => PICTOS.find((p) => p.key === k)?.emoji).join(' ')}</p>}
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {PICTOS.map((p) => (
              <button key={p.key} onClick={() => setPictoSeq([...pictoSeq, p.key])} className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl bg-slate-50 p-2 text-center hover:bg-brand-50 dark:bg-white/5">
                <span className="text-3xl" aria-hidden>{p.emoji}</span>
                <span className="text-[11px] font-semibold leading-tight">{pictoText(p, lang)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-slate-200 bg-white px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 dark:border-white/5 dark:bg-navy-900">
        <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto" role="toolbar" aria-label={t('msg.a11y_tools')}>
          <button className="chip shrink-0" aria-pressed={pictoOpen} onClick={() => setPictoOpen(!pictoOpen)}><LayoutGrid className="h-4 w-4" aria-hidden /> {t('msg.pictograms')}</button>
          <Link className="chip shrink-0" to={`/${role}/sign-language?conversation=${id}`}><Hand className="h-4 w-4" aria-hidden /> {t('home.sign_ai')}</Link>
          <button className="chip shrink-0" aria-pressed={listening} onClick={toggleDictation}>{listening ? <MicOff className="h-4 w-4" aria-hidden /> : <AudioLines className="h-4 w-4" aria-hidden />} {listening ? t('msg.listening') : t('msg.stt')}</button>
          <button className="chip shrink-0" onClick={() => { const last = [...data.messages].reverse().find((m) => m.sender_id !== userId && m.body); if (last) speak(last.body, lang) }}><Volume2 className="h-4 w-4" aria-hidden /> {t('msg.tts_last')}</button>
          {['Oui ✅', 'Non ❌', '⏳', '🙏'].map((q, i) => (
            <button key={q} className="chip shrink-0" onClick={() => send(i === 2 ? t('msg.quick_wait') : i === 3 ? t('msg.quick_thanks') : i === 0 ? t('msg.quick_yes') : t('msg.quick_no'))}>{i === 0 ? t('msg.quick_yes') : i === 1 ? t('msg.quick_no') : q}</button>
          ))}
        </div>
        <form onSubmit={submit} className="flex items-end gap-1.5">
          <label className="btn btn-ghost h-11 w-11 shrink-0 cursor-pointer !px-0" aria-label={t('msg.attach_image')}>
            <ImagePlus className="h-5 w-5" aria-hidden />
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && attach(e.target.files[0], 'image')} />
          </label>
          <label className="btn btn-ghost h-11 w-11 shrink-0 cursor-pointer !px-0" aria-label={t('msg.attach_doc')}>
            <Paperclip className="h-5 w-5" aria-hidden />
            <input type="file" accept=".pdf,.doc,.docx,.txt,image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && attach(e.target.files[0], 'document')} />
          </label>
          <label htmlFor="msg" className="sr-only">{t('msg.placeholder')}</label>
          <textarea
            id="msg"
            rows={1}
            value={text}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(e as unknown as FormEvent) } }}
            placeholder={t('msg.placeholder')}
            className="input max-h-32 min-h-11 flex-1 resize-none !rounded-3xl !py-2.5"
          />
          {text.trim() ? (
            <button className="btn btn-primary h-11 w-11 shrink-0 !rounded-full !px-0" aria-label={t('msg.send')} disabled={busy}>{busy ? <Spinner /> : <Send className="h-5 w-5 rtl:-scale-x-100" aria-hidden />}</button>
          ) : (
            <button type="button" onClick={toggleVoice} className={`btn h-11 w-11 shrink-0 !rounded-full !px-0 ${recording ? 'btn-danger animate-pulse' : 'btn-secondary'}`} aria-label={recording ? t('msg.stop_voice') : t('msg.record_voice')}>
              {recording ? <Square className="h-5 w-5" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
            </button>
          )}
        </form>
        {profile && <span className="sr-only">{profile.full_name}</span>}
      </div>
      <ReportModal open={report} onClose={() => setReport(false)} conversationId={id} bookingId={data.conv.booking_id} targetUserId={data.other?.id} defaultCategory="communication" />
    </div>
  )
}
