/**
 * Modular client for the external AI backend (FastAPI — see Backend/ai-service).
 * No secret keys here: the frontend only knows the public base URL. Any provider
 * credentials live server-side.
 *
 * When VITE_AI_API_URL is not set (or the service is unreachable) the client returns
 * results explicitly flagged `demo: true`. The UI must label these as simulated —
 * they are never presented as real AI recognition.
 */
import type { SignVocabulary } from './types'
import { apiAccessToken } from './backend/api'

// With the NestJS backend (VITE_API_URL), AI calls go through its authenticated proxy (/api/sign-language/*, /api/speech/*).
const API = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '')
const BASE = API ? new URL(API).origin : (import.meta.env.VITE_AI_API_URL as string | undefined)?.replace(/\/$/, '') || ''
const HEALTH_PATH = API ? '/api/sign-language/health' : '/health'

export const aiConfigured = () => !!BASE

export interface SignPrediction {
  demo: boolean
  expression_key: string | null
  text: string
  confidence: number
  alternatives: { key: string; text: string; confidence: number }[]
  model_version: string
}
export interface Transcription {
  demo: boolean
  text: string
  language: string
}
export interface TranslationResult {
  demo: boolean
  matched: { key: string; start: number; end: number }[]
  unsupported: string[]
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 20000)
  try {
    const token = API ? apiAccessToken() : null
    const headers = new Headers(init.headers)
    if (token) headers.set('Authorization', `Bearer ${token}`)
    const r = await fetch(`${BASE}${path}`, { ...init, headers, signal: ctrl.signal })
    if (!r.ok) throw new Error(`AI service error ${r.status}`)
    return (await r.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

export async function aiHealth(): Promise<{ ok: boolean; model_version?: string; demo?: boolean; speech_model?: boolean }> {
  if (!BASE) return { ok: false, demo: true }
  try {
    return { ok: true, ...(await call<{ model_version: string; demo: boolean; speech_model: boolean }>(HEALTH_PATH, { method: 'GET' })) }
  } catch {
    return { ok: false }
  }
}

/** POST /api/sign-language/predict — video is sent, never stored by the frontend. */
export async function predictSign(video: Blob, lang: string): Promise<SignPrediction | null> {
  if (!BASE) return null // caller switches to labeled demo mode
  const fd = new FormData()
  fd.append('video', video, 'sign.webm')
  fd.append('language', 'LST')
  fd.append('ui_language', lang)
  fd.append('store', 'false')
  return call<SignPrediction>('/api/sign-language/predict', { method: 'POST', body: fd })
}

/** POST /api/speech/transcribe */
export async function transcribe(audio: Blob, lang: string): Promise<Transcription | null> {
  if (!BASE) return null
  const fd = new FormData()
  fd.append('audio', audio, 'speech.webm')
  fd.append('language', lang)
  return call<Transcription>('/api/speech/transcribe', { method: 'POST', body: fd })
}

/** POST /api/sign-language/translate — text → supported LST expressions. Falls back to local keyword matching. */
export async function translateToSigns(text: string, vocab: SignVocabulary[]): Promise<TranslationResult> {
  if (BASE) {
    try {
      return await call<TranslationResult>('/api/sign-language/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, target: 'LST' }) })
    } catch {
      /* fall back to local */
    }
  }
  return { demo: true, ...localTranslate(text, vocab) }
}

/** GET /api/sign-language/vocabulary */
export async function remoteVocabulary(): Promise<SignVocabulary[] | null> {
  if (!BASE) return null
  try {
    return await call<SignVocabulary[]>('/api/sign-language/vocabulary', { method: 'GET' })
  } catch {
    return null
  }
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s'-]/gu, ' ')

// Same matching rules as Backend/ai-service/app/main.py (multi-word keywords, Arabic clitics).
const AR_PREFIXES = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ب', 'ل', 'ف']
const tokenMatches = (w: string, k: string) =>
  k === w || (k.length > 4 && w.startsWith(k)) || AR_PREFIXES.some((p) => w.startsWith(p) && w.length - p.length >= 3 && w.slice(p.length) === k)

export function localTranslate(text: string, vocab: SignVocabulary[]) {
  const words = norm(text).replace(/[-']/g, ' ').split(/\s+/).filter(Boolean)
  const keywords = vocab
    .flatMap((v) => v.keywords.map((k) => ({ toks: norm(k).replace(/[-']/g, ' ').split(/\s+/).filter(Boolean), key: v.key })))
    .filter((k) => k.toks.length)
    .sort((a, b) => b.toks.length - a.toks.length)
  const matched: { key: string; start: number; end: number }[] = []
  const used = new Set<number>()
  for (let i = 0; i < words.length; ) {
    const hit = keywords.find(({ toks }) => i + toks.length <= words.length && toks.every((k, j) => tokenMatches(words[i + j], k)))
    if (!hit) {
      i += 1
      continue
    }
    if (!matched.some((m) => m.key === hit.key)) matched.push({ key: hit.key, start: i, end: i + hit.toks.length - 1 })
    for (let j = 0; j < hit.toks.length; j++) used.add(i + j)
    i += hit.toks.length
  }
  const stop = new Set(['le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'je', 'vous', 'tu', 'il', 'elle', 'et', 'a', 'à', 'the', 'i', 'you', 'is', 'to', 'and', 'of', 'in', 'est', 'ai', 'avez', 'suis', 'pour', 'avec', 'votre', 'mon', 'ma', 'my', 'your', 'في', 'من', 'على', 'و'])
  const unsupported = words.filter((w, i) => !used.has(i) && !stop.has(w) && w.length > 2)
  return { matched, unsupported }
}

/** Demo-mode simulated prediction: user explicitly picks the example they performed. */
export function simulatedPrediction(v: SignVocabulary, lang: string): SignPrediction {
  const label = lang === 'ar' ? v.label_ar : lang === 'en' ? v.label_en : v.label_fr
  return { demo: true, expression_key: v.key, text: label, confidence: 0.9, alternatives: [], model_version: 'demo-simulation' }
}

// ---------- Browser speech helpers ----------
type SR = { lang: string; interimResults: boolean; continuous: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: (e: { error: string }) => void; onend: () => void; start: () => void; stop: () => void }

export function speechRecognitionSupported() {
  const w = window as unknown as Record<string, unknown>
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition)
}

export function startBrowserRecognition(lang: string, onText: (t: string, final: boolean) => void, onEnd: (err?: string) => void) {
  const w = window as unknown as Record<string, new () => SR>
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) {
    onEnd('unsupported')
    return () => {}
  }
  const r = new Ctor()
  r.lang = lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-US' : 'fr-FR'
  r.interimResults = true
  r.continuous = false
  r.onresult = (e) => {
    const res = Array.from(e.results as ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>)
    const text = res.map((x) => x[0].transcript).join(' ')
    onText(text, !!res[res.length - 1]?.isFinal)
  }
  r.onerror = (e) => onEnd(e.error)
  r.onend = () => onEnd()
  r.start()
  return () => r.stop()
}

export function speak(text: string, lang: string, rate = 1) {
  if (!('speechSynthesis' in window)) return false
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = lang === 'ar' ? 'ar-SA' : lang === 'en' ? 'en-US' : 'fr-FR'
  u.rate = rate
  window.speechSynthesis.speak(u)
  return true
}
