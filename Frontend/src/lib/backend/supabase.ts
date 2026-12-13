import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Backend, Change } from './types'
import type { TableName } from '../types'

const PRIVATE_BUCKETS = new Set(['nurse-documents', 'chat-attachments', 'booking-attachments', 'report-attachments'])

export function createSupabaseBackend(url: string, anonKey: string): Backend {
  const sb: SupabaseClient = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } })
  const err = (e: { message: string } | null) => {
    if (e) throw new Error(e.message)
  }
  return {
    mode: 'supabase',
    async currentUserId() {
      const { data } = await sb.auth.getSession()
      return data.session?.user.id ?? null
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password })
      err(error)
      return data.user!.id
    },
    async signUp(email, password, meta) {
      // role is validated again server-side by the handle_new_user trigger (admin can never be self-assigned)
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: meta } })
      err(error)
      if (!data.session) throw new Error('Check your inbox to confirm your email, then sign in.')
      return data.user!.id
    },
    async signOut() {
      await sb.auth.signOut()
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s?.user.id ?? null))
      return () => data.subscription.unsubscribe()
    },
    async select(table, q) {
      let query = sb.from(table).select('*')
      if (q?.eq) for (const [k, v] of Object.entries(q.eq)) query = query.eq(k, v as never)
      if (q?.in) for (const [k, v] of Object.entries(q.in)) query = query.in(k, v as never[])
      if (q?.order) query = query.order(q.order.column, { ascending: q.order.ascending ?? true })
      if (q?.limit) query = query.limit(q.limit)
      const { data, error } = await query
      err(error)
      return (data ?? []) as never
    },
    async get(table, id) {
      const key = table === 'accessibility_preferences' ? 'user_id' : 'id'
      const { data, error } = await sb.from(table).select('*').eq(key, id).maybeSingle()
      err(error)
      return data as never
    },
    async insert(table, row) {
      const { data, error } = await sb.from(table).insert(row as never).select().single()
      err(error)
      return data as never
    },
    async update(table, id, patch) {
      const key = table === 'accessibility_preferences' ? 'user_id' : 'id'
      const { data, error } = await sb.from(table).update(patch as never).eq(key, id).select().single()
      err(error)
      return data as never
    },
    async upsert(table, row, key = 'id' as never) {
      const { data, error } = await sb.from(table).upsert(row as never, { onConflict: key }).select().single()
      err(error)
      return data as never
    },
    async remove(table, id) {
      const { error } = await sb.from(table).delete().eq('id', id)
      err(error)
    },
    async rpc(fn, args) {
      const { data, error } = await sb.rpc(fn, args)
      err(error)
      return data as never
    },
    subscribe(tables, cb) {
      const ch = sb.channel(`db-${Math.random().toString(36).slice(2)}`)
      for (const t of tables)
        ch.on('postgres_changes' as never, { event: '*', schema: 'public', table: t }, (p: { eventType: Change['type']; new: unknown; old: unknown }) =>
          cb({ table: t as TableName, type: p.eventType, row: p.eventType === 'DELETE' ? p.old : p.new }),
        )
      ch.subscribe()
      return () => {
        sb.removeChannel(ch)
      }
    },
    broadcast(topic, event, payload) {
      sb.channel(topic).send({ type: 'broadcast', event, payload })
    },
    onBroadcast(topic, cb) {
      const ch = sb.channel(topic).on('broadcast', { event: '*' }, (m) => cb(m.event, m.payload)).subscribe()
      return () => {
        sb.removeChannel(ch)
      }
    },
    async upload(bucket, path, file) {
      const { error } = await sb.storage.from(bucket).upload(path, file, { upsert: true })
      err(error)
      if (PRIVATE_BUCKETS.has(bucket)) {
        const { data, error: e2 } = await sb.storage.from(bucket).createSignedUrl(path, 60 * 60 * 24 * 7)
        err(e2)
        return data!.signedUrl
      }
      return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl
    },
  }
}
