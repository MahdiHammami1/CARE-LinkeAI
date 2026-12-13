import { Body, Controller, Get, HttpCode, Injectable, Logger, Post, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator'
import { memoryStorage } from 'multer'
import { Public } from '../auth/auth.guard'
import { AppError } from '../common/errors'
import { env } from '../config/env'

const unavailable = (msg = 'The sign language service is temporarily unavailable. You can type your message instead.') => new AppError('AI_SERVICE_UNAVAILABLE', msg, 503)
const MEDIA_TYPES = /^(video|audio)\/[\w.+-]+(;.*)?$/

/**
 * Proxy to the existing Python AI service (Backend/ai-service). The model is not reimplemented here.
 * Media is kept in memory only, forwarded once, and never stored or logged.
 * Simple circuit breaker: after 3 consecutive failures, calls fail fast for 30 s.
 */
@Injectable()
export class AiClient {
  private readonly log = new Logger('AI')
  private failures = 0
  private openUntil = 0

  async request<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
    if (Date.now() < this.openUntil) throw unavailable()
    const e = env()
    try {
      const r = await fetch(`${e.AI_SERVICE_URL.replace(/\/$/, '')}${path}`, { ...init, signal: AbortSignal.timeout(e.AI_TIMEOUT_MS) })
      const body = (await r.json().catch(() => ({}))) as T
      if (r.status >= 500 && r.status !== 503) throw new Error(`upstream ${r.status}`)
      this.failures = 0
      return { status: r.status, body }
    } catch (err) {
      if (++this.failures >= 3) this.openUntil = Date.now() + 30000
      this.log.warn(`AI service call failed (${path}): ${(err as Error).name}`) // no payload in logs
      throw unavailable()
    }
  }

  /** Maps upstream 4xx/503 to the standard error format. */
  async forward<T>(path: string, init: RequestInit = {}): Promise<T> {
    const { status, body } = await this.request<T & { detail?: string }>(path, init)
    if (status === 503) throw unavailable(typeof body.detail === 'string' ? body.detail : undefined)
    if (status === 415) throw new AppError('UNSUPPORTED_MEDIA', typeof body.detail === 'string' ? body.detail : 'Unsupported or unreadable media', 415)
    if (status >= 400) throw new AppError('AI_REQUEST_REJECTED', typeof body.detail === 'string' ? body.detail : 'Request rejected by the AI service', status)
    return body
  }
}

class TranslateDto {
  @IsString() @MaxLength(1000) text: string
  @IsOptional() @IsIn(['LST']) target?: string
}

function media(file: Express.Multer.File | undefined, field: string) {
  if (!file) throw new AppError('VALIDATION_ERROR', `Missing ${field} file`, 400)
  if (!MEDIA_TYPES.test(file.mimetype)) throw new AppError('UNSUPPORTED_MEDIA', 'Only audio/video files are accepted', 415)
  const fd = new FormData()
  fd.append(field, new Blob([file.buffer], { type: file.mimetype }), field === 'video' ? 'sign.webm' : 'speech.webm')
  return fd
}
const upload = (field: string) => FileInterceptor(field, { storage: memoryStorage(), limits: { fileSize: env().UPLOAD_MAX_SIZE_MB * 1024 * 1024, files: 1 } })

@ApiTags('ai')
@ApiBearerAuth()
@Controller()
export class AiController {
  constructor(private readonly ai: AiClient) {}

  @Public()
  @Get('sign-language/health')
  async health() {
    const h = await this.ai.forward<Record<string, unknown>>('/health')
    return { ...h, demo: !!h.demo || env().AI_DEMO_MODE, confidence_threshold: env().SIGN_LANGUAGE_CONFIDENCE_THRESHOLD }
  }

  @Public()
  @Get('sign-language/model-info')
  async modelInfo() {
    const h = await this.ai.forward<Record<string, unknown>>('/health')
    return {
      model_version: h.model_version, sign_model: h.sign_model, speech_model: h.speech_model, vocabulary_size: h.vocabulary_size,
      scope: 'Isolated static hand signs (TunSL, 57 classes). Not a full Tunisian Sign Language translation model.',
      demo: !!h.demo || env().AI_DEMO_MODE,
    }
  }

  @Public()
  @Get('sign-language/vocabulary')
  vocabulary() {
    return this.ai.forward('/api/sign-language/vocabulary')
  }

  @Post('sign-language/translate')
  @HttpCode(200)
  translate(@Body() dto: TranslateDto) {
    return this.ai.forward('/api/sign-language/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: dto.text, target: 'LST' }) })
  }

  /** Low-confidence results are flagged so the UI asks the user to confirm; nothing is ever sent automatically. */
  @Post('sign-language/predict')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload('video'))
  async predict(@UploadedFile() file: Express.Multer.File, @Body() body: { ui_language?: string }) {
    const fd = media(file, 'video')
    fd.append('language', 'LST')
    fd.append('ui_language', ['fr', 'en', 'ar'].includes(String(body?.ui_language)) ? String(body.ui_language) : 'fr')
    fd.append('store', 'false')
    const r = await this.ai.forward<{ confidence?: number }>('/api/sign-language/predict', { method: 'POST', body: fd })
    return { ...r, low_confidence: (r.confidence ?? 0) < env().SIGN_LANGUAGE_CONFIDENCE_THRESHOLD, requires_confirmation: true }
  }

  @Post('speech/transcribe')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(upload('audio'))
  transcribe(@UploadedFile() file: Express.Multer.File, @Body() body: { language?: string }) {
    const fd = media(file, 'audio')
    fd.append('language', ['fr', 'en', 'ar'].includes(String(body?.language)) ? String(body.language) : 'fr')
    return this.ai.forward('/api/speech/transcribe', { method: 'POST', body: fd })
  }
}
