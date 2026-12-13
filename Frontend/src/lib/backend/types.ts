import type { TableMap, TableName } from '../types'

export interface Query<T> {
  eq?: Partial<Record<keyof T & string, unknown>>
  in?: Partial<Record<keyof T & string, unknown[]>>
  order?: { column: keyof T & string; ascending?: boolean }
  limit?: number
}

export interface Change<T = unknown> {
  table: TableName
  type: 'INSERT' | 'UPDATE' | 'DELETE'
  row: T
}

export interface SignUpMeta {
  role: 'patient' | 'nurse'
  full_name: string
  phone: string
}

export interface Backend {
  mode: 'supabase' | 'demo' | 'api'
  // ----- auth -----
  currentUserId(): Promise<string | null>
  signIn(email: string, password: string): Promise<string>
  signUp(email: string, password: string, meta: SignUpMeta): Promise<string>
  signOut(): Promise<void>
  onAuthChange(cb: (userId: string | null) => void): () => void
  // ----- data -----
  select<K extends TableName>(table: K, q?: Query<TableMap[K]>): Promise<TableMap[K][]>
  get<K extends TableName>(table: K, id: string): Promise<TableMap[K] | null>
  insert<K extends TableName>(table: K, row: Partial<TableMap[K]>): Promise<TableMap[K]>
  update<K extends TableName>(table: K, id: string, patch: Partial<TableMap[K]>): Promise<TableMap[K]>
  upsert<K extends TableName>(table: K, row: Partial<TableMap[K]>, key?: keyof TableMap[K] & string): Promise<TableMap[K]>
  remove<K extends TableName>(table: K, id: string): Promise<void>
  rpc<R = unknown>(fn: string, args: Record<string, unknown>): Promise<R>
  // ----- realtime -----
  subscribe(tables: TableName[], cb: (c: Change) => void): () => void
  broadcast(topic: string, event: string, payload: Record<string, unknown>): void
  onBroadcast(topic: string, cb: (event: string, payload: Record<string, unknown>) => void): () => void
  // ----- storage -----
  upload(bucket: 'avatars' | 'nurse-documents' | 'chat-attachments' | 'booking-attachments' | 'report-attachments', path: string, file: File | Blob): Promise<string>
  resetDemo?(): void
}
