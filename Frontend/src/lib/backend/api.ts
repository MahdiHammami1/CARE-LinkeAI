/**
 * CareLink NestJS backend (Backend/api): REST + Socket.IO, same Backend interface as the demo and Supabase modes.
 * Selected when VITE_API_URL is set. Only public URLs are known here; no secret ever reaches the browser.
 * Access control is enforced by the server (roles come from the database, never from the client).
 */
import { io, type Socket } from 'socket.io-client'
import type { Backend, Change } from './types'

const SESSION_KEY = 'carelink-api-session'
type Session = { user_id: string; access_token: string; refresh_token: string }

let session: Session | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null
  } catch {
    return null
  }
})()

/** Current access token, used by the AI client to call the proxied sign language endpoints. */
export const apiAccessToken = () => session?.access_token ?? null

export function createApiBackend(apiUrl: string, socketUrl: string): Backend {
  const API = apiUrl.replace(/\/$/, '')
  const authListeners = new Set<(id: string | null) => void>()
  const changeListeners = new Set<(c: Change) => void>()
  const bListeners = new Set<(topic: string, event: string, payload: Record<string, unknown>) => void>()

  const setSession = (s: Session | null) => {
    const changedUser = (session?.user_id ?? null) !== (s?.user_id ?? null)
    session = s
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s))
    else localStorage.removeItem(SESSION_KEY)
    reconnect()
    if (changedUser) authListeners.forEach((l) => l(s?.user_id ?? null))
  }

  // ---------- realtime ----------
  const socket: Socket = io(socketUrl, { autoConnect: false, transports: ['websocket', 'polling'], auth: (cb) => cb({ token: session?.access_token }) })
  socket.on('change', (c: Change) => changeListeners.forEach((l) => l(c)))
  socket.on('broadcast', (m: { topic: string; event: string; payload: Record<string, unknown> }) => bListeners.forEach((l) => l(m.topic, m.event, m.payload)))
  socket.on('auth_error', () => void refresh().catch(() => undefined))
  function reconnect() {
    socket.disconnect()
    socket.connect()
  }
  socket.connect()

  // ---------- HTTP ----------
  let refreshing: Promise<void> | null = null
  function refresh(): Promise<void> {
    if (!session) return Promise.reject(new Error('Not authenticated'))
    refreshing ??= (async () => {
      try {
        const r = await fetch(`${API}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: session!.refresh_token }) })
        if (!r.ok) {
          setSession(null)
          throw new Error('Session expired, please sign in again')
        }
        setSession((await r.json()) as Session)
      } finally {
        refreshing = null
      }
    })()
    return refreshing
  }

  async function req<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
    const headers: Record<string, string> = {}
    if (session) headers.Authorization = `Bearer ${session.access_token}`
    const isForm = body instanceof FormData
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
    let r: Response
    try {
      r = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) })
    } catch {
      throw new Error('Server unreachable. Check your connection and try again.')
    }
    if (r.status === 401 && retry && session && !path.startsWith('/auth/')) {
      await refresh()
      return req<T>(method, path, body, false)
    }
    const data = await r.json().catch(() => null)
    if (!r.ok) throw new Error(data?.error?.message ?? `Request failed (${r.status})`)
    return data as T
  }

  return {
    mode: 'api',
    async currentUserId() {
      if (!session) return null
      try {
        await req('GET', '/auth/me')
        return session?.user_id ?? null
      } catch {
        return session?.user_id ?? null // offline: keep the session, calls will fail with a clear message
      }
    },
    async signIn(email, password) {
      setSession(await req<Session>('POST', '/auth/login', { email, password }))
      return session!.user_id
    },
    async signUp(email, password, meta) {
      setSession(await req<Session>('POST', '/auth/register', { email, password, ...meta }))
      return session!.user_id
    },
    async signOut() {
      const rt = session?.refresh_token
      setSession(null)
      await req('POST', '/auth/logout', { refresh_token: rt }).catch(() => undefined)
    },
    onAuthChange(cb) {
      authListeners.add(cb)
      return () => authListeners.delete(cb)
    },
    select: (table, q) => req('POST', `/data/${table}/query`, q ?? {}),
    get: (table, id) => req('GET', `/data/${table}/${encodeURIComponent(id)}`),
    insert: (table, row) => req('POST', `/data/${table}`, row),
    update: (table, id, patch) => req('PATCH', `/data/${table}/${encodeURIComponent(id)}`, patch),
    upsert: (table, row, key) => req('PUT', `/data/${table}`, { row, key }),
    async remove(table, id) {
      await req('DELETE', `/data/${table}/${encodeURIComponent(id)}`)
    },
    async rpc(fn, args) {
      return (await req<{ data: never }>('POST', `/rpc/${fn}`, args ?? {})).data
    },
    subscribe(tables, cb) {
      const l = (c: Change) => tables.includes(c.table) && cb(c)
      changeListeners.add(l)
      return () => changeListeners.delete(l)
    },
    broadcast(topic, event, payload) {
      socket.emit('broadcast', { topic, event, payload })
    },
    onBroadcast(topic, cb) {
      const l = (tp: string, ev: string, pl: Record<string, unknown>) => tp === topic && cb(ev, pl)
      bListeners.add(l)
      return () => bListeners.delete(l)
    },
    async upload(bucket, path, file) {
      const fd = new FormData()
      fd.append('path', path)
      fd.append('file', file, (file as File).name || 'upload')
      return (await req<{ url: string }>('POST', `/uploads/${bucket}`, fd)).url
    },
  }
}
