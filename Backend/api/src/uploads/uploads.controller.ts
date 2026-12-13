import { Body, Controller, Get, Param, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger'
import { createHmac, timingSafeEqual } from 'crypto'
import type { Request, Response } from 'express'
import { createReadStream, existsSync } from 'fs'
import { mkdir, writeFile } from 'fs/promises'
import { memoryStorage } from 'multer'
import { join, resolve } from 'path'
import { AuthUser, CurrentUser, Public } from '../auth/auth.guard'
import { AppError, forbidden, notFound } from '../common/errors'
import { env } from '../config/env'
import { DbService, now, uid } from '../db/db.service'
import { INTERNAL } from '../db/tables'

const IMG = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }
const PDF = { 'application/pdf': '.pdf' }
const AUDIO = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'video/webm': '.webm' }
const BUCKETS: Record<string, { types: Record<string, string>; public: boolean }> = {
  avatars: { types: IMG, public: true },
  'nurse-documents': { types: { ...IMG, ...PDF }, public: false },
  'chat-attachments': { types: { ...IMG, ...PDF, ...AUDIO }, public: false },
  'booking-attachments': { types: { ...IMG, ...PDF }, public: false },
  'report-attachments': { types: { ...IMG, ...PDF }, public: false },
}
const ROOT = resolve(process.cwd(), 'storage')
const SIGNED_TTL_S = 7 * 24 * 3600
const NAME_RE = /^[a-f0-9-]{36}\.(jpg|png|webp|pdf|webm|ogg|mp3|m4a)$/

const sign = (key: string, exp: number) => createHmac('sha256', env().STORAGE_SIGNING_SECRET).update(`${key}:${exp}`).digest('base64url')

/** Magic-number check so the declared MIME type cannot be spoofed with a different file. */
function sniff(buf: Buffer, mime: string) {
  const hex = buf.subarray(0, 12).toString('hex')
  if (mime === 'image/jpeg') return hex.startsWith('ffd8ff')
  if (mime === 'image/png') return hex.startsWith('89504e47')
  if (mime === 'image/webp') return hex.startsWith('52494646') && buf.subarray(8, 12).toString() === 'WEBP'
  if (mime === 'application/pdf') return buf.subarray(0, 5).toString() === '%PDF-'
  return true // audio containers vary; served with nosniff and their declared audio type only
}

@ApiTags('uploads')
@ApiBearerAuth()
@Controller('uploads')
export class UploadsController {
  constructor(private readonly db: DbService) {}

  /**
   * Stores a file under storage/<bucket>/<user id>/<uuid>.<ext>. The client-chosen path is never used as a file name.
   * Returns a public URL (avatars) or a signed URL valid 7 days (private buckets), like Supabase Storage.
   */
  @Post(':bucket')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: env().UPLOAD_MAX_SIZE_MB * 1024 * 1024, files: 1 } }))
  async upload(@Param('bucket') bucket: string, @UploadedFile() file: Express.Multer.File, @Body('path') path: string | undefined, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const cfg = BUCKETS[bucket]
    if (!cfg) throw notFound('Bucket')
    if (!file) throw new AppError('VALIDATION_ERROR', 'Missing file', 400)
    const mime = file.mimetype.split(';')[0].trim().toLowerCase()
    const ext = cfg.types[mime]
    if (!ext || !sniff(file.buffer, mime)) throw new AppError('UNSUPPORTED_MEDIA', 'File type not allowed', 415)
    if (bucket === 'nurse-documents' && u.role !== 'nurse') throw forbidden()
    if (bucket === 'chat-attachments') {
      // client path is "<conversationId>/..." : only participants may attach files to a conversation
      const conv = await this.db.byId('conversations', String(path ?? '').split('/')[0])
      if (!conv || (conv.patient_id !== u.id && conv.nurse_id !== u.id)) throw forbidden('Not a participant of this conversation')
    }
    const name = `${uid()}${ext}`
    const dir = join(ROOT, bucket, u.id)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, name), file.buffer)
    await this.db.col(INTERNAL.uploads).insertOne({ _id: uid() as never, bucket, path: `${u.id}/${name}`, owner_id: u.id, mime, size: file.size, created_at: now() })
    const base = `${req.protocol}://${req.get('host')}/api/uploads/${bucket}/${u.id}/${name}`
    if (cfg.public) return { url: base }
    const exp = Math.floor(Date.now() / 1000) + SIGNED_TTL_S
    return { url: `${base}?exp=${exp}&sig=${sign(`${bucket}/${u.id}/${name}`, exp)}` }
  }

  @Public()
  @Get(':bucket/:owner/:name')
  async serve(@Param('bucket') bucket: string, @Param('owner') owner: string, @Param('name') name: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    const cfg = BUCKETS[bucket]
    if (!cfg || !/^[\w-]{1,64}$/.test(owner) || !NAME_RE.test(name)) throw notFound('File')
    const key = `${bucket}/${owner}/${name}`
    if (!cfg.public) {
      const e = Number(exp)
      const expected = Buffer.from(sign(key, e))
      const given = Buffer.from(String(sig ?? ''))
      if (!(e > Date.now() / 1000) || expected.length !== given.length || !timingSafeEqual(expected, given)) throw forbidden('Link expired or invalid')
    }
    const meta = await this.db.col(INTERNAL.uploads).findOne({ bucket, path: `${owner}/${name}` })
    const file = join(ROOT, bucket, owner, name)
    if (!meta || !existsSync(file)) throw notFound('File')
    res.setHeader('Content-Type', String(meta.mime))
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    res.setHeader('Cache-Control', cfg.public ? 'public, max-age=86400' : 'private, max-age=3600')
    createReadStream(file).pipe(res)
  }
}
