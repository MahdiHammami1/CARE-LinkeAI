import { Injectable } from '@nestjs/common'
import { ThrottlerGuard } from '@nestjs/throttler'
import { JwtService } from '@nestjs/jwt'
import { env } from '../config/env'

/**
 * Rate limit per signed-in user instead of per IP: on a shared IP (localhost, office NAT)
 * several accounts and tabs would otherwise exhaust one common budget.
 * Only a token with a valid signature selects the user bucket; anything else falls back to the IP.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  private readonly jwt = new JwtService()

  protected getTracker(req: { headers?: { authorization?: unknown }; ips?: string[]; ip?: string }): Promise<string> {
    const header: unknown = req.headers?.authorization
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      try {
        const { sub } = this.jwt.verify<{ sub?: string }>(header.slice(7), { secret: env().JWT_ACCESS_SECRET })
        if (sub) return Promise.resolve(`user:${sub}`)
      } catch {
        // invalid or expired token: count it against the IP
      }
    }
    return Promise.resolve(`ip:${req.ips?.length ? req.ips[0] : req.ip}`)
  }
}
