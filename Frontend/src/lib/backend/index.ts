import { createApiBackend } from './api'
import { createLocalBackend } from './local'
import { createSupabaseBackend } from './supabase'
import type { Backend } from './types'

const apiUrl = import.meta.env.VITE_API_URL as string | undefined
const socketUrl = (import.meta.env.VITE_SOCKET_URL as string | undefined) || (apiUrl ? new URL(apiUrl).origin : '')
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** NestJS API (VITE_API_URL) > Supabase > self-contained demo mode. */
export const backend: Backend = apiUrl ? createApiBackend(apiUrl, socketUrl) : url && key ? createSupabaseBackend(url, key) : createLocalBackend()
export type { Backend, Change, Query } from './types'