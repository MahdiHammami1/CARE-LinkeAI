import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { JwtModule } from '@nestjs/jwt'
import { ThrottlerModule } from '@nestjs/throttler'
import { AiClient, AiController } from './ai/ai.controller'
import { AuthController } from './auth/auth.controller'
import { AuthGuard, TokenVerifier } from './auth/auth.guard'
import { AuthService } from './auth/auth.service'
import { AllExceptionsFilter } from './common/errors'
import { UserThrottlerGuard } from './common/throttle.guard'
import { DataController } from './data/data.controller'
import { DbService } from './db/db.service'
import { HealthController } from './health.controller'
import { RealtimeService } from './realtime/realtime.service'
import { RpcController } from './rpc/rpc.controller'
import { RpcService } from './rpc/rpc.service'
import { UploadsController } from './uploads/uploads.controller'

@Module({
  imports: [JwtModule.register({}), ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 1200 }])],
  controllers: [HealthController, AuthController, DataController, RpcController, UploadsController, AiController],
  providers: [
    DbService,
    TokenVerifier,
    RealtimeService,
    AuthService,
    RpcService,
    AiClient,
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
