/**
 * Demo seed: fictional data only, reused from the frontend demo dataset (Frontend/src/lib/backend/seed.ts).
 * - runs only when DEMO_MODE=true and NODE_ENV is not production;
 * - NON-destructive: never deletes or overwrites; rows whose id already exists are skipped (deterministic ids,
 *   so running it twice is a no-op);
 * - demo passwords come from DEMO_PASSWORD (env) and are stored as bcrypt hashes.
 */
import 'reflect-metadata'
import * as bcrypt from 'bcryptjs'
import { MongoBulkWriteError } from 'mongodb'
import { env } from '../src/config/env'
import { DbService, Doc, now } from '../src/db/db.service'
import { INTERNAL, TABLES } from '../src/db/tables'
import { buildSeed } from '../../../Frontend/src/lib/backend/seed'

async function main() {
  const e = env()
  if (!e.DEMO_MODE) throw new Error('Refusing to seed: DEMO_MODE is not true')
  if (e.NODE_ENV === 'production') throw new Error('Refusing to seed in production')
  if (e.DEMO_PASSWORD.length < 8) throw new Error('Set DEMO_PASSWORD (8+ characters) in .env')

  const db = new DbService()
  await db.onModuleInit() // connects + ensures indexes; logs the database name only
  const data = buildSeed() as Record<string, Record<string, unknown>[]>
  const insert = async (name: string, docs: Doc[]) => {
    if (!docs.length) return 0
    try {
      return (await db.db.collection<Doc>(name).insertMany(docs, { ordered: false })).insertedCount
    } catch (err) {
      if (err instanceof MongoBulkWriteError && err.writeErrors && [err.writeErrors].flat().every((w) => w.code === 11000)) return err.insertedCount
      throw err
    }
  }

  const hash = await bcrypt.hash(e.DEMO_PASSWORD, 12)
  const users = (data.auth_users as { id: string; email: string }[]).map((u) => ({ _id: u.id, email: u.email, password_hash: hash, created_at: now() }))
  const report: Record<string, number> = { users: await insert(INTERNAL.users, users) }
  for (const t of TABLES) report[t] = await insert(t, (data[t] ?? []).map((r) => db.toDb(t, r) as Doc))

  // reserve time slots of already-confirmed demo missions (no double booking on top of demo data)
  const SLOT = 30 * 60000
  const active = await db.find('bookings', { status: { $in: ['confirmed', 'on_the_way', 'arrived', 'in_progress'] } })
  const slots = active.map((b) => ({ _id: `seed-${b.id}`, nurse_id: b.nurse_id, slot: new Date(Math.floor(new Date(b.scheduled_at).getTime() / SLOT) * SLOT).toISOString(), booking_id: b.id, created_at: now() }))
  report.nurse_reservations = await insert(INTERNAL.reservations, slots)

  console.log(`Seed done in database "${e.MONGODB_DATABASE}" (inserted, existing rows skipped):`)
  console.table(report)
  console.log('Demo accounts: <slug>@demo.carelink.tn (e.g. admin@, nurse/patient slugs from the demo dataset) — password: value of DEMO_PASSWORD')
  await db.onModuleDestroy()
}

main().catch((err) => {
  console.error(`Seed failed: ${(err as Error).message}`)
  process.exit(1)
})
