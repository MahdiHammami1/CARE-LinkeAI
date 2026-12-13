import { Injectable } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import * as bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'crypto'
import { env } from '../config/env'
import { AppError } from '../common/errors'
import { DbService, now, uid } from '../db/db.service'
import { INTERNAL } from '../db/tables'
import { RealtimeService } from '../realtime/realtime.service'
import type { RegisterDto } from './auth.dto'

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const DAY = 86400000

function durationMs(v: string) {
  const m = /^(\d+)([smhd])$/.exec(v)
  if (!m) return 7 * DAY
  return Number(m[1]) * { s: 1000, m: 60000, h: 3600000, d: DAY }[m[2] as 's' | 'm' | 'h' | 'd']
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DbService,
    private readonly jwt: JwtService,
    private readonly rt: RealtimeService,
  ) {}

  private async issue(userId: string) {
    const e = env()
    const access_token = await this.jwt.signAsync({ sub: userId }, { secret: e.JWT_ACCESS_SECRET, expiresIn: e.JWT_ACCESS_EXPIRATION })
    const refresh_token = randomBytes(48).toString('base64url')
    await this.db.col(INTERNAL.refreshTokens).insertOne({
      _id: uid() as never,
      user_id: userId,
      token_hash: sha256(refresh_token), // only the hash is stored
      expires_at: new Date(Date.now() + durationMs(e.JWT_REFRESH_EXPIRATION)),
      created_at: new Date(),
    })
    return { user_id: userId, access_token, refresh_token, expires_in: Math.round(durationMs(e.JWT_ACCESS_EXPIRATION) / 1000) }
  }

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase()
    const id = uid()
    try {
      await this.db.col(INTERNAL.users).insertOne({ _id: id as never, email, password_hash: await bcrypt.hash(dto.password, 12), created_at: now() })
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw new AppError('EMAIL_TAKEN', 'Email already registered', 409)
      throw e
    }
    const profile = await this.db.insert('profiles', {
      id, role: dto.role, full_name: dto.full_name.trim(), phone: dto.phone.trim(), email,
      avatar_url: null, language: 'fr', account_status: 'active', is_demo: false,
    })
    this.rt.publish([{ table: 'profiles', type: 'INSERT', row: profile }])
    return this.issue(id)
  }

  async login(emailRaw: string, password: string) {
    const email = emailRaw.trim().toLowerCase()
    const user = await this.db.col(INTERNAL.users).findOne({ email })
    // same error and similar timing for unknown email and wrong password
    const ok = await bcrypt.compare(password, (user?.password_hash as string) ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva')
    if (!user || !ok) throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401)
    const profile = await this.db.byId('profiles', String(user._id))
    if (profile?.account_status === 'suspended') throw new AppError('ACCOUNT_SUSPENDED', 'Account suspended. Contact support.', 403)
    return this.issue(String(user._id))
  }

  /** Rotation: a refresh token works once. Reusing a consumed token revokes every session of that user. */
  async refresh(token: string) {
    const tokens = this.db.col(INTERNAL.refreshTokens)
    const hash = sha256(token)
    // atomically consume (concurrent refreshes with the same token: only one wins)
    const doc = await tokens.findOneAndUpdate({ token_hash: hash, consumed: { $ne: true } }, { $set: { consumed: true } })
    if (!doc) {
      const reused = await tokens.findOne({ token_hash: hash })
      if (reused) await tokens.deleteMany({ user_id: reused.user_id })
      throw new AppError(reused ? 'REFRESH_REUSED' : 'REFRESH_INVALID', 'Session expired, please sign in again', 401)
    }
    if ((doc.expires_at as Date).getTime() < Date.now()) throw new AppError('REFRESH_INVALID', 'Session expired, please sign in again', 401)
    return this.issue(doc.user_id as string)
  }

  async logout(token: string | undefined) {
    if (token) await this.db.col(INTERNAL.refreshTokens).deleteOne({ token_hash: sha256(token) })
    return { success: true }
  }

  async changePassword(userId: string, current: string, next: string) {
    const user = await this.db.col(INTERNAL.users).findOne({ _id: userId as never })
    if (!user || !(await bcrypt.compare(current, user.password_hash as string))) throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect', 400)
    await this.db.col(INTERNAL.users).updateOne({ _id: userId as never }, { $set: { password_hash: await bcrypt.hash(next, 12) } })
    await this.db.col(INTERNAL.refreshTokens).deleteMany({ user_id: userId }) // sign out other sessions
    return { success: true }
  }

  /**
   * No email provider is configured: the reset token is created (hashed, 30 min) and returned in the
   * response only outside production so the flow can be tested. In production it must be emailed.
   */
  async forgotPassword(emailRaw: string) {
    const user = await this.db.col(INTERNAL.users).findOne({ email: emailRaw.trim().toLowerCase() })
    let devToken: string | undefined
    if (user) {
      devToken = randomBytes(32).toString('base64url')
      await this.db.col(INTERNAL.users).updateOne({ _id: user._id }, { $set: { reset_hash: sha256(devToken), reset_expires: Date.now() + 30 * 60000 } })
    }
    const out: Record<string, unknown> = { success: true, message: 'If this email is registered, a reset link has been sent.' }
    if (env().NODE_ENV !== 'production' && devToken) out.dev_reset_token = devToken
    return out
  }

  async resetPassword(token: string, next: string) {
    const user = await this.db.col(INTERNAL.users).findOne({ reset_hash: sha256(token), reset_expires: { $gt: Date.now() } })
    if (!user) throw new AppError('RESET_INVALID', 'Reset link invalid or expired', 400)
    await this.db.col(INTERNAL.users).updateOne({ _id: user._id }, { $set: { password_hash: await bcrypt.hash(next, 12) }, $unset: { reset_hash: '', reset_expires: '' } })
    await this.db.col(INTERNAL.refreshTokens).deleteMany({ user_id: user._id })
    return { success: true }
  }
}
