import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { JwtService } from '@nestjs/jwt'
import { env } from '../config/env'
import { AppError } from '../common/errors'
import { DbService, Row } from '../db/db.service'

export type Role = 'patient' | 'nurse' | 'admin'
export interface AuthUser {
  id: string
  role: Role
  profile: Row
}

export const PUBLIC = 'isPublic'
/** Route reachable without a token. */
export const Public = () => SetMetadata(PUBLIC, true)
export const ROLES = 'roles'
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles)
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user as AuthUser)

/** Verifies an access token and loads the user from the database (role and status are never taken from the token). */
@Injectable()
export class TokenVerifier {
  constructor(
    private readonly jwt: JwtService,
    private readonly db: DbService,
  ) {}

  async verify(token: string | undefined): Promise<AuthUser> {
    if (!token) throw new AppError('UNAUTHORIZED', 'Authentication required', 401)
    let sub: string
    try {
      sub = (await this.jwt.verifyAsync<{ sub: string }>(token, { secret: env().JWT_ACCESS_SECRET })).sub
    } catch {
      throw new AppError('TOKEN_INVALID', 'Session expired, please sign in again', 401)
    }
    const profile = await this.db.byId('profiles', sub)
    if (!profile) throw new AppError('UNAUTHORIZED', 'Account not found', 401)
    if (profile.account_status === 'suspended') throw new AppError('ACCOUNT_SUSPENDED', 'Account suspended. Contact support.', 403)
    return { id: profile.id, role: profile.role, profile }
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: TokenVerifier,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const targets = [ctx.getHandler(), ctx.getClass()]
    const req = ctx.switchToHttp().getRequest()
    const header: string | undefined = req.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) {
      if (token) req.user = await this.verifier.verify(token).catch(() => undefined) // optional identity
      return true
    }
    req.user = await this.verifier.verify(token)
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, targets)
    if (roles && !roles.includes(req.user.role)) throw new AppError('FORBIDDEN', 'Insufficient role', 403)
    return true
  }
}
