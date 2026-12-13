import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import type { Response } from 'express'

/** Business error with a stable code, mapped to {success:false,error:{code,message}}. */
export class AppError extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: number = HttpStatus.BAD_REQUEST,
  ) {
    super({ code, message }, status)
  }
}

export const forbidden = (msg = 'You are not allowed to perform this action') => new AppError('FORBIDDEN', msg, 403)
export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`, 404)
export const conflict = (code: string, msg: string) => new AppError(code, msg, 409)

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE', 415: 'UNSUPPORTED_MEDIA_TYPE', 429: 'TOO_MANY_REQUESTS', 503: 'SERVICE_UNAVAILABLE',
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Error')

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const body = exception.getResponse() as string | { code?: string; message?: string | string[] }
      const raw = typeof body === 'string' ? body : Array.isArray(body.message) ? body.message.join('; ') : (body.message ?? exception.message)
      const message = status === 429 ? 'Too many requests, please try again in a moment' : raw
      const code = (typeof body === 'object' && body.code) || CODE_BY_STATUS[status] || 'ERROR'
      return res.status(status).json({ success: false, error: { code, message } })
    }
    // never leak internals to the client
    this.log.error(exception instanceof Error ? exception.stack : String(exception))
    res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error' } })
  }
}
