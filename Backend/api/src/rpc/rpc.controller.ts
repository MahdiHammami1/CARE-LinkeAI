import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { AuthUser, CurrentUser } from '../auth/auth.guard'
import { assertSafe } from '../data/data.controller'
import { RpcService } from './rpc.service'

@ApiTags('rpc')
@ApiBearerAuth()
@Controller('rpc')
export class RpcController {
  constructor(private readonly rpc: RpcService) {}

  @Post(':fn')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Business operation',
    description:
      'complete_registration, create_booking, submit_offer, accept_offer, reject_booking, cancel_booking, update_booking_status, update_nurse_location, confirm_completion, pay_booking (simulated), submit_review, get_or_create_conversation, send_message, mark_read, submit_report, respond_report, admin_update_report, admin_verify_nurse, admin_set_account_status, admin_update_settings, admin_upsert_service, expire_stale_bookings',
  })
  async call(@Param('fn') fn: string, @Body() args: Record<string, unknown>, @CurrentUser() u: AuthUser) {
    assertSafe(args)
    return { data: await this.rpc.call(u, fn, args ?? {}) }
  }
}
