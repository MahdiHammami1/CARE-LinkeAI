import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { Collection, Db, Document, Filter, MongoClient, MongoServerError } from 'mongodb'
import { env } from '../config/env'
import { HAS_UPDATED_AT, INTERNAL, MONEY_FIELDS, MONEY_MAPS, Table } from './tables'

export type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
/** Stored document: string ids. */
export type Doc = { _id: string } & Row

export const now = () => new Date().toISOString()
export const uid = () => randomUUID()
const toMillimes = (v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) : v)
const toTnd = (v: unknown) => (typeof v === 'number' ? v / 1000 : v)

export const isDuplicateKey = (e: unknown) => e instanceof MongoServerError && e.code === 11000

/**
 * Thin data layer over MongoDB.
 * - ids are strings (UUID) stored in `_id` and exposed as `id`, the format the existing frontend uses;
 * - money fields are integer millimes in the database and TND in the API;
 * - nurses get a GeoJSON `location` (2dsphere) kept in sync with base_lat/base_lng.
 */
@Injectable()
export class DbService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Db')
  private client: MongoClient
  db: Db

  async onModuleInit() {
    const e = env()
    this.client = new MongoClient(e.MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
    await this.client.connect()
    this.db = this.client.db(e.MONGODB_DATABASE)
    await this.ensureIndexes()
    this.log.log(`Connected to MongoDB database "${e.MONGODB_DATABASE}"`) // never log the URI
  }

  async onModuleDestroy() {
    await this.client?.close()
  }

  async ping() {
    await this.db.command({ ping: 1 })
    return true
  }

  col(name: Table | (typeof INTERNAL)[keyof typeof INTERNAL]): Collection<Doc> {
    return this.db.collection(name)
  }

  // ---------- conversions ----------
  toDb(table: Table, row: Row): Row {
    const out: Row = { ...row }
    if ('id' in out) {
      out._id = out.id
      delete out.id
    }
    for (const f of MONEY_FIELDS[table] ?? []) if (f in out) out[f] = toMillimes(out[f])
    for (const f of MONEY_MAPS[table] ?? [])
      if (out[f] && typeof out[f] === 'object') out[f] = Object.fromEntries(Object.entries(out[f]).map(([k, v]) => [k, toMillimes(v)]))
    if (table === 'nurses' && typeof out.base_lat === 'number' && typeof out.base_lng === 'number')
      out.location = { type: 'Point', coordinates: [out.base_lng, out.base_lat] }
    return out
  }

  fromDb(table: Table, doc: Document | null): Row | null {
    if (!doc) return null
    const { _id, location, ...rest } = doc as Row // eslint-disable-line @typescript-eslint/no-unused-vars
    const out: Row = { id: _id, ...rest }
    for (const f of MONEY_FIELDS[table] ?? []) if (f in out) out[f] = toTnd(out[f])
    for (const f of MONEY_MAPS[table] ?? [])
      if (out[f] && typeof out[f] === 'object') out[f] = Object.fromEntries(Object.entries(out[f]).map(([k, v]) => [k, toTnd(v)]))
    return out
  }

  /** Filter in API terms (id, TND) -> MongoDB filter. */
  filter(table: Table, f: Row): Filter<Doc> {
    return this.toDb(table, f)
  }

  // ---------- generic operations (API units in and out) ----------
  async find(table: Table, f: Filter<Doc> = {}, opts: { sort?: Row; limit?: number } = {}): Promise<Row[]> {
    let cur = this.col(table).find(f)
    if (opts.sort) cur = cur.sort(opts.sort)
    if (opts.limit) cur = cur.limit(opts.limit)
    return (await cur.toArray()).map((d) => this.fromDb(table, d)!)
  }

  async findOne(table: Table, f: Filter<Doc>): Promise<Row | null> {
    return this.fromDb(table, await this.col(table).findOne(f))
  }

  byId(table: Table, id: string) {
    return this.findOne(table, { _id: id as never })
  }

  async insert(table: Table, row: Row): Promise<Row> {
    const full: Row = { id: uid(), created_at: now(), ...row }
    if (HAS_UPDATED_AT.has(table)) full.updated_at = full.updated_at ?? now()
    await this.col(table).insertOne(this.toDb(table, full) as Doc)
    return full
  }

  /** Conditional update: returns the updated row, or null when `where` no longer matches (lost race). */
  async update(table: Table, id: string, patch: Row, where: Filter<Doc> = {}): Promise<Row | null> {
    const p: Row = { ...patch }
    delete p.id
    if (HAS_UPDATED_AT.has(table)) p.updated_at = now()
    const res = await this.col(table).findOneAndUpdate({ ...where, _id: id as never }, { $set: this.toDb(table, p) }, { returnDocument: 'after' })
    return this.fromDb(table, res)
  }

  async remove(table: Table, id: string): Promise<Row | null> {
    return this.fromDb(table, await this.col(table).findOneAndDelete({ _id: id as never }))
  }

  private async ensureIndexes() {
    const c = (n: Parameters<DbService['col']>[0]) => this.col(n)
    await Promise.all([
      c(INTERNAL.users).createIndex({ email: 1 }, { unique: true }),
      c(INTERNAL.refreshTokens).createIndex({ token_hash: 1 }, { unique: true }),
      c(INTERNAL.refreshTokens).createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
      // a nurse time slot (30 min) can belong to one confirmed booking only: database-enforced, no double booking
      c(INTERNAL.reservations).createIndex({ nurse_id: 1, slot: 1 }, { unique: true }),
      c(INTERNAL.reservations).createIndex({ booking_id: 1 }),
      c(INTERNAL.uploads).createIndex({ bucket: 1, path: 1 }, { unique: true }),
      c('profiles').createIndex({ email: 1 }, { unique: true, sparse: true }),
      c('profiles').createIndex({ role: 1 }),
      c('nurses').createIndex({ location: '2dsphere' }),
      c('nurses').createIndex({ verification_status: 1 }),
      c('nurse_specialties').createIndex({ nurse_id: 1, service_id: 1 }, { unique: true }),
      c('nurse_availability').createIndex({ nurse_id: 1 }),
      c('accessibility_preferences').createIndex({ user_id: 1 }, { unique: true }),
      c('bookings').createIndex({ patient_id: 1, created_at: -1 }),
      c('bookings').createIndex({ nurse_id: 1, created_at: -1 }),
      c('bookings').createIndex({ status: 1, expires_at: 1 }),
      // only one active offer per booking
      c('booking_offers').createIndex({ booking_id: 1 }, { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active_offer' }),
      c('booking_offers').createIndex({ booking_id: 1, created_at: 1 }),
      c('booking_status_history').createIndex({ booking_id: 1, created_at: 1 }),
      c('nurse_locations').createIndex({ booking_id: 1 }, { unique: true }),
      c('conversations').createIndex({ patient_id: 1, nurse_id: 1 }, { unique: true }),
      c('messages').createIndex({ conversation_id: 1, created_at: 1 }),
      // one successful payment per booking
      c('payments').createIndex({ booking_id: 1 }, { unique: true, partialFilterExpression: { status: 'paid' }, name: 'one_paid_payment' }),
      // one review per participant per booking
      c('reviews').createIndex({ booking_id: 1, direction: 1 }, { unique: true }),
      c('reviews').createIndex({ target_id: 1 }),
      c('reports').createIndex({ reporter_id: 1 }),
      c('notifications').createIndex({ user_id: 1, created_at: -1 }),
      c('sign_language_vocabulary').createIndex({ key: 1 }, { unique: true }),
    ])
  }
}
