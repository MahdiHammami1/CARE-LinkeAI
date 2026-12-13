import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import type { Filter, Sort } from 'mongodb'
import { AuthUser, CurrentUser, Public } from '../auth/auth.guard'
import { AppError, notFound } from '../common/errors'
import { DbService, Doc, Row, isDuplicateKey } from '../db/db.service'
import { KEY_FIELD, Table, isTable } from '../db/tables'
import { RealtimeService } from '../realtime/realtime.service'
import { AccessContext, checkWrite, readFilter } from './access'

const KEY_RE = /^[a-z_]{1,40}$/
const bad = (m: string) => new AppError('BAD_REQUEST', m, 400)
const isPrimitive = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v)

/** Rejects MongoDB operators / dotted keys anywhere in client data (NoSQL injection guard). */
export function assertSafe(v: unknown, depth = 0): void {
  if (depth > 6) throw bad('Payload too deep')
  if (Array.isArray(v)) return v.forEach((x) => assertSafe(x, depth + 1))
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k.startsWith('$') || k.includes('.')) throw bad('Invalid field name')
      assertSafe(x, depth + 1)
    }
  }
}

function table(name: string): Table {
  if (!isTable(name)) throw notFound('Table')
  return name
}
const col = (k: string) => (k === 'id' ? '_id' : k)

interface Query {
  eq?: Record<string, unknown>
  in?: Record<string, unknown[]>
  order?: { column: string; ascending?: boolean }
  limit?: number
}

/**
 * Generic data API used by the frontend Backend interface (select/get/insert/update/upsert/remove).
 * Reads are restricted by row-level rules; direct writes are limited to an allow-list (data/access.ts).
 */
@ApiTags('data')
@ApiBearerAuth()
@Controller('data')
export class DataController {
  constructor(
    private readonly db: DbService,
    private readonly rt: RealtimeService,
  ) {}

  private ctx(u?: AuthUser) {
    return new AccessContext(u, this.db)
  }

  @Public()
  @Post(':table/query')
  @HttpCode(200)
  async select(@Param('table') name: string, @Body() q: Query, @CurrentUser() u?: AuthUser) {
    const t = table(name)
    const where: Row = {}
    for (const [k, v] of Object.entries(q?.eq ?? {})) {
      if (!KEY_RE.test(k) || !isPrimitive(v)) throw bad('Invalid eq filter')
      where[k] = v
    }
    const and: Filter<Doc>[] = [this.db.filter(t, where), await readFilter(t, this.ctx(u))]
    for (const [k, v] of Object.entries(q?.in ?? {})) {
      if (!KEY_RE.test(k) || !Array.isArray(v) || v.length > 1000 || !v.every(isPrimitive)) throw bad('Invalid in filter')
      and.push({ [col(k)]: { $in: v } })
    }
    let sort: Sort | undefined
    if (q?.order) {
      if (!KEY_RE.test(String(q.order.column))) throw bad('Invalid order')
      sort = { [col(q.order.column)]: q.order.ascending === false ? -1 : 1 }
    }
    const limit = q?.limit == null ? undefined : Number(q.limit)
    if (limit !== undefined && !(Number.isInteger(limit) && limit > 0 && limit <= 1000)) throw bad('Invalid limit')
    return this.db.find(t, { $and: and }, { sort: sort as Row, limit })
  }

  @Public()
  @Get(':table/:id')
  async get(@Param('table') name: string, @Param('id') id: string, @CurrentUser() u?: AuthUser) {
    const t = table(name)
    return (await this.db.findOne(t, { $and: [{ [col(KEY_FIELD[t] ?? 'id')]: id }, await readFilter(t, this.ctx(u))] })) ?? null
  }

  private async existing(t: Table, id: string) {
    return this.db.findOne(t, { [col(KEY_FIELD[t] ?? 'id')]: id })
  }

  @Post(':table')
  async insert(@Param('table') name: string, @Body() row: Row, @CurrentUser() u: AuthUser) {
    const t = table(name)
    assertSafe(row)
    const clean = checkWrite(t, 'insert', this.ctx(u), row ?? {}, null)
    try {
      const out = await this.db.insert(t, clean)
      this.rt.publish([{ table: t, type: 'INSERT', row: out }])
      return out
    } catch (e) {
      if (isDuplicateKey(e)) throw new AppError('DUPLICATE', 'This record already exists', 409)
      throw e
    }
  }

  @Patch(':table/:id')
  async update(@Param('table') name: string, @Param('id') id: string, @Body() patch: Row, @CurrentUser() u: AuthUser) {
    const t = table(name)
    assertSafe(patch)
    const cur = await this.existing(t, id)
    if (!cur) throw notFound('Record')
    const clean = checkWrite(t, 'update', this.ctx(u), patch ?? {}, cur)
    if (!Object.keys(clean).length) return cur
    const out = await this.db.update(t, cur.id, clean)
    if (out) this.rt.publish([{ table: t, type: 'UPDATE', row: out }])
    return out
  }

  /** Upsert keyed by `id` or the table's natural key (accessibility_preferences.user_id). */
  @Put(':table')
  async upsert(@Param('table') name: string, @Body() body: { row: Row; key?: string }, @CurrentUser() u: AuthUser) {
    const t = table(name)
    const key = body?.key ?? 'id'
    if (key !== 'id' && key !== KEY_FIELD[t]) throw bad('Invalid upsert key')
    const row = body?.row ?? {}
    const cur = row[key] ? await this.existing(t, String(row[key])) : null
    return cur ? this.update(name, String(row[key]), row, u) : this.insert(name, row, u)
  }

  @Delete(':table/:id')
  async remove(@Param('table') name: string, @Param('id') id: string, @CurrentUser() u: AuthUser) {
    const t = table(name)
    const cur = await this.existing(t, id)
    if (!cur) return { success: true }
    checkWrite(t, 'remove', this.ctx(u), {}, cur)
    const out = await this.db.remove(t, cur.id)
    if (out) this.rt.publish([{ table: t, type: 'DELETE', row: out }])
    return { success: true }
  }
}
