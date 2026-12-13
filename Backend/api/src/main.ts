import 'reflect-metadata'
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { json, urlencoded } from 'express'
import helmet from 'helmet'
import { AppModule } from './app.module'
import { env } from './config/env'
import { RealtimeService } from './realtime/realtime.service'

/** Shared setup, also used by the e2e tests. */
export function configure(app: INestApplication) {
  const e = env()
  app.setGlobalPrefix('api')
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
  app.use(json({ limit: '1mb' }), urlencoded({ extended: false, limit: '1mb' }))
  app.enableCors({ origin: e.FRONTEND_URL, credentials: true })
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
  if (e.NODE_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('CareLink AI API').setDescription('Backend for CareLink AI (NestJS + MongoDB + Socket.IO)').setVersion('1.0').addBearerAuth().build(),
    )
    SwaggerModule.setup('api/docs', app, doc)
  }
  app.get(RealtimeService).attach(app.getHttpServer())
  app.enableShutdownHooks()
}

async function bootstrap() {
  const e = env()
  const app = await NestFactory.create(AppModule, { bodyParser: false })
  configure(app)
  await app.listen(e.PORT)
  new Logger('Bootstrap').log(`CareLink API listening on port ${e.PORT} (docs: /api/docs)`)
}

if (require.main === module) void bootstrap()
