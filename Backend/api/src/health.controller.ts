import { Controller, Get } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { Public } from './auth/auth.guard'
import { AppError } from './common/errors'
import { DbService } from './db/db.service'

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}

  @Public()
  @Get()
  live() {
    return { status: 'ok' }
  }

  @Public()
  @Get('ready')
  async ready() {
    try {
      await this.db.ping()
    } catch {
      throw new AppError('DATABASE_UNAVAILABLE', 'Database unavailable', 503)
    }
    return { status: 'ok', database: 'up' }
  }
}
