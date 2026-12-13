/**
 * End-to-end tests against a dedicated database (MONGODB_DATABASE=carelink_ai_test, dropped before the run).
 * The business database is never touched. The AI service is replaced by a local stub server.
 */
import type { INestApplication } from '@nestjs/common'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { io as ioClient } from 'socket.io-client'
import request from 'supertest'

const TEST_DB = 'carelink_ai_test'
let app: INestApplication
let stub: Server
let http: ReturnType<typeof request>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any

const FUTURE = new Date(Date.now() + 3 * 86400000)
FUTURE.setUTCHours(9, 0, 0, 0)
const at = (days: number) => new Date(FUTURE.getTime() + days * 86400000).toISOString()

async function startAiStub() {
  stub = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok', demo: false, model_version: 'stub', sign_model: true, speech_model: false }))
    if (req.url === '/api/sign-language/predict') {
      req.resume()
      return req.on('end', () => res.end(JSON.stringify({ demo: false, expression_key: 'douleur', text: 'Douleur', confidence: 0.42, alternatives: [], model_version: 'stub' })))
    }
    res.statusCode = 503 // translate: simulate the model being unavailable
    res.end(JSON.stringify({ detail: 'stub unavailable' }))
  })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(stub.address() as AddressInfo).port}`
}

beforeAll(async () => {
  process.env.NODE_ENV = 'test'
  process.env.MONGODB_DATABASE = TEST_DB
  process.env.AI_SERVICE_URL = await startAiStub()
  process.env.AI_TIMEOUT_MS = '3000'
  require('dotenv').config() // secrets from .env (never printed); MONGODB_DATABASE above is not overridden
  if (process.env.MONGODB_DATABASE !== TEST_DB) throw new Error('Refusing to run e2e tests outside the test database')

  const { Test } = await import('@nestjs/testing')
  const { AppModule } = await import('../src/app.module')
  const { configure } = await import('../src/main')
  const { DbService } = await import('../src/db/db.service')
  const { MongoClient } = await import('mongodb')
  // fresh test database (only this one)
  const c = new MongoClient(process.env.MONGODB_URI!)
  await c.connect()
  await c.db(TEST_DB).dropDatabase()
  await c.close()

  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile()
  app = mod.createNestApplication({ bodyParser: false })
  configure(app)
  await app.listen(0)
  http = request(app.getHttpServer())
  db = app.get(DbService)
})

afterAll(async () => {
  await app?.close()
  stub?.close()
})

const auth = (t: string) => ({ Authorization: `Bearer ${t}` })
async function register(role: string, email: string) {
  const r = await http.post('/api/auth/register').send({ email, password: 'Str0ngPass!', full_name: `Test ${role}`, phone: '+216 20 000 000', role })
  expect(r.status).toBe(201)
  return r.body as { user_id: string; access_token: string; refresh_token: string }
}
const rpc = (token: string, fn: string, args: object) => http.post(`/api/rpc/${fn}`).set(auth(token)).send(args)

let patient: Awaited<ReturnType<typeof register>>
let patient2: Awaited<ReturnType<typeof register>>
let nurse: Awaited<ReturnType<typeof register>>
const SERVICE = 'svc-test'

describe('auth & roles', () => {
  it('rejects public admin registration', async () => {
    const r = await http.post('/api/auth/register').send({ email: 'x@test.tn', password: 'Str0ngPass!', full_name: 'X', phone: '1', role: 'admin' })
    expect(r.status).toBe(400)
    expect(r.body.success).toBe(false)
  })

  it('registers patients and a nurse, completes registration', async () => {
    patient = await register('patient', 'patient@test.tn')
    patient2 = await register('patient', 'patient2@test.tn')
    nurse = await register('nurse', 'nurse@test.tn')
    await db.insert('services', { id: SERVICE, slug: 'test', name_fr: 'Soin test', name_en: 'Test', name_ar: 'Test', icon: 'x', avg_price: 30, min_price: 20, max_price: 60, duration_min: 30, requires_prescription: false, active: true, sort_order: 1 })
    for (const p of [patient, patient2]) expect((await rpc(p.access_token, 'complete_registration', { payload: { address: '1 rue de Tunis', city: 'Tunis', lat: 36.8, lng: 10.18 } })).status).toBe(200)
    expect((await rpc(nurse.access_token, 'complete_registration', { payload: { lat: 36.8, lng: 10.18, city: 'Tunis', specialties: [SERVICE] } })).status).toBe(200)
    const me = await http.get('/api/auth/me').set(auth(nurse.access_token))
    expect(me.body.role).toBe('nurse')
  })

  it('a nurse cannot self-verify, a patient cannot call admin operations', async () => {
    const r = await http.patch(`/api/data/nurses/${nurse.user_id}`).set(auth(nurse.access_token)).send({ verification_status: 'verified', bio: 'hello' })
    expect(r.status).toBe(200)
    expect(r.body.verification_status).toBe('pending')
    expect((await rpc(patient.access_token, 'admin_verify_nurse', { nurse_id: nurse.user_id, decision: 'verified' })).status).toBe(403)
    await db.update('nurses', nurse.user_id, { verification_status: 'verified' }) // protected provisioning (admin)
  })

  it('refresh tokens rotate and cannot be reused', async () => {
    const r1 = await http.post('/api/auth/refresh').send({ refresh_token: patient2.refresh_token })
    expect(r1.status).toBe(200)
    const reuse = await http.post('/api/auth/refresh').send({ refresh_token: patient2.refresh_token })
    expect(reuse.status).toBe(401)
    patient2 = (await http.post('/api/auth/login').send({ email: 'patient2@test.tn', password: 'Str0ngPass!' })).body
  })

  it('anonymous access is limited', async () => {
    expect((await http.post('/api/data/bookings/query').send({})).body).toEqual([])
    expect((await http.post('/api/rpc/create_booking').send({})).status).toBe(401)
    expect((await http.post('/api/data/services/query').send({})).body.length).toBe(1)
    expect((await http.post('/api/data/bookings/query').set(auth(patient.access_token)).send({ eq: { patient_id: { $ne: null } } })).status).toBe(400)
  })
})

describe('booking negotiation', () => {
  let bookingId: string
  const book = (token: string, price: number, scheduled_at: string) =>
    rpc(token, 'create_booking', { nurse_id: nurse.user_id, service_id: SERVICE, address: '1 rue de Tunis', lat: 36.8, lng: 10.18, proposed_price: price, scheduled_at, is_immediate: false })
  const activeOffer = async (id: string, token: string) => (await http.post('/api/data/booking_offers/query').set(auth(token)).send({ eq: { booking_id: id, status: 'active' } })).body[0]

  it('30 → 35 → 33, accepted', async () => {
    const b = await book(patient.access_token, 30, at(0))
    expect(b.status).toBe(200)
    bookingId = b.body.data.id
    expect((await rpc(nurse.access_token, 'submit_offer', { booking_id: bookingId, amount: 35 })).status).toBe(200)
    expect((await rpc(patient.access_token, 'submit_offer', { booking_id: bookingId, amount: 33 })).status).toBe(200)
    const offer = await activeOffer(bookingId, nurse.access_token)
    expect(offer.amount).toBe(33)
    expect((await rpc(nurse.access_token, 'accept_offer', { offer_id: offer.id })).status).toBe(200)
    const booking = (await http.get(`/api/data/bookings/${bookingId}`).set(auth(patient.access_token))).body
    expect(booking.status).toBe('confirmed')
    expect(booking.agreed_price).toBe(33)
    const offers = (await http.post('/api/data/booking_offers/query').set(auth(patient.access_token)).send({ eq: { booking_id: bookingId } })).body
    expect(offers.map((o: { status: string }) => o.status).sort()).toEqual(['accepted', 'superseded', 'superseded'])
    // stored in integer millimes
    expect((await db.col('bookings').findOne({ _id: bookingId })).agreed_price).toBe(33000)
  })

  it('rejects out-of-range prices and superseded offers', async () => {
    const b = await book(patient.access_token, 30, at(2))
    const id = b.body.data.id
    expect((await rpc(nurse.access_token, 'submit_offer', { booking_id: id, amount: 500 })).status).toBe(400)
    const first = await activeOffer(id, nurse.access_token)
    await rpc(nurse.access_token, 'submit_offer', { booking_id: id, amount: 34 })
    expect((await rpc(nurse.access_token, 'accept_offer', { offer_id: first.id })).status).toBe(409) // superseded
  })

  it('other users cannot read or act on a booking', async () => {
    expect((await http.get(`/api/data/bookings/${bookingId}`).set(auth(patient2.access_token))).body).toEqual({})
    expect((await rpc(patient2.access_token, 'cancel_booking', { booking_id: bookingId })).status).toBe(403)
    expect((await http.post('/api/data/bookings/query').set(auth(patient2.access_token)).send({})).body).toEqual([])
  })

  it('concurrent accepts: exactly one wins', async () => {
    const b = await book(patient2.access_token, 30, at(1))
    const id = b.body.data.id
    await rpc(nurse.access_token, 'submit_offer', { booking_id: id, amount: 32 })
    const offer = await activeOffer(id, patient2.access_token)
    const results = await Promise.all([1, 2, 3].map(() => rpc(patient2.access_token, 'accept_offer', { offer_id: offer.id })))
    expect(results.filter((r) => r.status === 200)).toHaveLength(1)
    expect(results.filter((r) => r.status === 409)).toHaveLength(2)
  })

  it('no double booking of the same nurse slot', async () => {
    const b = await book(patient2.access_token, 30, at(0)) // same time as the confirmed booking
    const id = b.body.data.id
    await rpc(nurse.access_token, 'submit_offer', { booking_id: id, amount: 31 })
    const offer = await activeOffer(id, patient2.access_token)
    const r = await rpc(patient2.access_token, 'accept_offer', { offer_id: offer.id })
    expect(r.status).toBe(409)
    expect(r.body.error.code).toBe('NURSE_UNAVAILABLE')
    expect((await activeOffer(id, patient2.access_token)).id).toBe(offer.id) // compensated: offer active again
  })

  it('several cares in one visit: prices add up, nurse must provide each care', async () => {
    await db.insert('services', { id: 'svc-test-2', slug: 'test2', name_fr: 'Soin test 2', name_en: 'Test 2', name_ar: 'Test 2', icon: 'x', avg_price: 20, min_price: 10, max_price: 40, duration_min: 30, requires_prescription: false, active: true, sort_order: 2 })
    const args = { nurse_id: nurse.user_id, address: '1 rue de Tunis', lat: 36.8, lng: 10.18, scheduled_at: at(7) }
    // nurse does not provide svc-test-2 yet
    expect((await rpc(patient.access_token, 'create_booking', { ...args, service_ids: [SERVICE, 'svc-test-2'], proposed_price: 50 })).status).toBe(400)
    await db.insert('nurse_specialties', { nurse_id: nurse.user_id, service_id: 'svc-test-2' })
    // 30 + 20 = 50 TND; min = max(20+10, floor(50*0.7)=35) = 35
    expect((await rpc(patient.access_token, 'create_booking', { ...args, service_ids: [SERVICE, 'svc-test-2'], proposed_price: 30 })).status).toBe(400)
    const r = await rpc(patient.access_token, 'create_booking', { ...args, service_ids: [SERVICE, 'svc-test-2'], proposed_price: 50 })
    expect(r.status).toBe(200)
    expect(r.body.data.service_ids).toEqual([SERVICE, 'svc-test-2'])
    expect(r.body.data.service_id).toBe(SERVICE)
    expect(r.body.data.estimated_price).toBe(50)
    expect((await rpc(patient.access_token, 'cancel_booking', { booking_id: r.body.data.id })).status).toBe(200)
  })

  it('mission flow and duplicate payment prevention', async () => {
    for (const s of ['on_the_way', 'arrived', 'in_progress', 'completed']) expect((await rpc(nurse.access_token, 'update_booking_status', { booking_id: bookingId, status: s })).status).toBe(200)
    expect((await rpc(nurse.access_token, 'update_booking_status', { booking_id: bookingId, status: 'confirmed' })).status).toBe(400)
    expect((await rpc(patient.access_token, 'confirm_completion', { booking_id: bookingId })).status).toBe(200)
    const pays = await Promise.all([1, 2].map(() => rpc(patient.access_token, 'pay_booking', { booking_id: bookingId, method: 'cash' })))
    expect(pays.map((p) => p.status).sort()).toEqual([200, 409])
    const paid = pays.find((p) => p.status === 200)!.body.data
    expect(paid.amount).toBe(33)
    expect(paid.commission).toBe(3.3)
    expect(paid.simulated).toBe(true)
    expect((await rpc(patient.access_token, 'submit_review', { booking_id: bookingId, rating: 5 })).status).toBe(200)
    expect((await rpc(patient.access_token, 'submit_review', { booking_id: bookingId, rating: 4 })).status).toBe(409)
  })
})

describe('realtime', () => {
  it('pushes booking changes only to participants', async () => {
    const url = await app.getUrl()
    const connect = (token: string) => new Promise<ReturnType<typeof ioClient>>((res) => {
      const s = ioClient(url.replace('[::1]', 'localhost'), { auth: { token }, transports: ['websocket'] })
      s.on('connect', () => setTimeout(() => res(s), 200))
    })
    const n = await connect(nurse.access_token)
    const other = await connect(patient2.access_token)
    const got: string[] = []
    const leaked: string[] = []
    n.on('change', (c) => c.table === 'bookings' && got.push(c.row.id))
    other.on('change', (c) => c.table === 'bookings' && c.row.patient_id === patient.user_id && leaked.push(c.row.id))
    const b = await rpc(patient.access_token, 'create_booking', { nurse_id: nurse.user_id, service_id: SERVICE, address: '1 rue de Tunis', lat: 36.8, lng: 10.18, proposed_price: 30, scheduled_at: at(5) })
    await new Promise((r) => setTimeout(r, 500))
    expect(got).toContain(b.body.data.id)
    expect(leaked).toHaveLength(0)
    n.close()
    other.close()
  })
})

describe('AI proxy', () => {
  it('flags low-confidence predictions and never auto-sends', async () => {
    const r = await http.post('/api/sign-language/predict').set(auth(patient.access_token)).attach('video', Buffer.from('fake'), { filename: 's.webm', contentType: 'video/webm' })
    expect(r.status).toBe(200)
    expect(r.body.low_confidence).toBe(true)
    expect(r.body.requires_confirmation).toBe(true)
  })

  it('returns a clear 503 when the model is unavailable', async () => {
    const r = await http.post('/api/sign-language/translate').set(auth(patient.access_token)).send({ text: 'douleur' })
    expect(r.status).toBe(503)
    expect(r.body.error.code).toBe('AI_SERVICE_UNAVAILABLE')
  })

  it('requires authentication for predictions and rejects non-media uploads', async () => {
    expect((await http.post('/api/sign-language/predict').attach('video', Buffer.from('x'), 'a.webm')).status).toBe(401)
    const r = await http.post('/api/sign-language/predict').set(auth(patient.access_token)).attach('video', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' })
    expect(r.status).toBe(415)
  })
})
