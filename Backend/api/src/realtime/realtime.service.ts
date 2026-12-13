import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import type { Server as HttpServer } from 'http'
import { Server, Socket } from 'socket.io'
import { TokenVerifier } from '../auth/auth.guard'
import { env } from '../config/env'
import { DbService, Row } from '../db/db.service'
import type { Table } from '../db/tables'

export interface Change {
  table: Table
  type: 'INSERT' | 'UPDATE' | 'DELETE'
  row: Row
}

const EVERYONE = new Set<Table>(['services', 'app_settings', 'sign_language_vocabulary', 'nurse_specialties', 'nurse_availability'])

/**
 * Socket.IO realtime: each committed change is pushed only to the users allowed to read the row
 * (rooms `user:{id}`, `admin`, `all`), mirroring the read rules in data/access.ts.
 * Event `change` = {table, type, row}; event `broadcast` = ephemeral signals (typing indicator).
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly log = new Logger('Realtime')
  private io: Server | null = null

  constructor(
    private readonly db: DbService,
    private readonly verifier: TokenVerifier,
  ) {}

  attach(http: HttpServer) {
    this.io = new Server(http, { cors: { origin: env().FRONTEND_URL, credentials: true }, pingInterval: 25000, pingTimeout: 20000 })
    this.io.on('connection', (s) => this.onConnection(s))
  }

  onModuleDestroy() {
    this.io?.close()
  }

  private async onConnection(s: Socket) {
    const token = (s.handshake.auth?.token as string | undefined) ?? undefined
    s.join('all') // public tables only
    if (!token) return
    try {
      const user = await this.verifier.verify(token)
      s.data.userId = user.id
      s.join(`user:${user.id}`)
      if (user.role === 'admin') s.join('admin')
    } catch {
      s.emit('auth_error', { code: 'TOKEN_INVALID' })
      return
    }
    s.on('broadcast', (msg: { topic?: unknown; event?: unknown; payload?: unknown }) => this.relay(s, msg).catch(() => undefined))
  }

  /** Ephemeral signals; only `typing:{conversationId}` between the two participants is allowed. */
  private async relay(s: Socket, msg: { topic?: unknown; event?: unknown; payload?: unknown }) {
    const me = s.data.userId as string | undefined
    if (!me || typeof msg?.topic !== 'string' || typeof msg.event !== 'string') return
    const m = /^typing:([\w-]{1,64})$/.exec(msg.topic)
    if (!m) return
    const c = await this.db.byId('conversations', m[1])
    if (!c || (c.patient_id !== me && c.nurse_id !== me)) return
    const other = c.patient_id === me ? c.nurse_id : c.patient_id
    this.io?.to(`user:${other}`).emit('broadcast', { topic: msg.topic, event: msg.event.slice(0, 32), payload: { user: me } })
  }

  /** Push changes after they are committed. Never throws (realtime is best effort; data is the source of truth). */
  publish(changes: Change[]) {
    if (!this.io || !changes.length) return
    void Promise.all(changes.map((c) => this.deliver(c))).catch((e) => this.log.warn(`publish failed: ${(e as Error).message}`))
  }

  private async deliver(c: Change) {
    const rooms = await this.audience(c)
    if (rooms.length) this.io!.to(rooms).emit('change', c)
  }

  private async audience({ table, row }: Change): Promise<string[]> {
    if (EVERYONE.has(table)) return ['all']
    const users = (...ids: unknown[]) => ids.filter((x): x is string => typeof x === 'string' && !!x).map((x) => `user:${x}`)
    const booking = async (id: string) => (id ? await this.db.byId('bookings', id) : null)
    const counterparts = async (id: string) => {
      const bs = await this.db.find('bookings', { $or: [{ patient_id: id }, { nurse_id: id }] })
      return bs.map((b) => (b.patient_id === id ? b.nurse_id : b.patient_id))
    }
    switch (table) {
      case 'profiles':
        return row.role === 'nurse' ? ['all'] : ['admin', ...users(row.id, ...(await counterparts(row.id)))]
      case 'patients':
        return ['admin', ...users(row.id, ...(await counterparts(row.id)))]
      case 'nurses':
        return row.verification_status === 'verified' ? ['all'] : ['admin', ...users(row.id, ...(await counterparts(row.id)))]
      case 'nurse_documents':
        return ['admin', ...users(row.nurse_id)]
      case 'accessibility_preferences':
        return ['admin', ...users(row.user_id, ...(row.share_with_nurse ? await counterparts(row.user_id) : []))]
      case 'bookings':
        return ['admin', ...users(row.patient_id, row.nurse_id)]
      case 'booking_offers':
      case 'booking_status_history': {
        const b = await booking(row.booking_id)
        return b ? ['admin', ...users(b.patient_id, b.nurse_id)] : ['admin']
      }
      case 'nurse_locations': {
        const b = await booking(row.booking_id)
        const tracking = b && b.location_consent && ['on_the_way', 'arrived'].includes(b.status)
        return ['admin', ...users(row.nurse_id, tracking ? b.patient_id : null)]
      }
      case 'conversations':
        return ['admin', ...users(row.patient_id, row.nurse_id)]
      case 'messages': {
        const conv = await this.db.byId('conversations', row.conversation_id)
        return conv ? users(conv.patient_id, conv.nurse_id) : [] // private: no admin
      }
      case 'payments':
        return ['admin', ...users(row.payer_id, row.nurse_id)]
      case 'reviews':
        return ['admin', ...users(row.author_id, row.direction === 'patient_to_nurse' ? row.target_id : null)]
      case 'reports':
        return ['admin', ...users(row.reporter_id)]
      case 'notifications':
        return users(row.user_id)
      default:
        return ['admin'] // ai_interactions, audit_logs
    }
  }
}
