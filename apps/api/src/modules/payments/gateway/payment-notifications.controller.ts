import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { envLimit } from '../../../common/rate-limit/rate-limit.guard';
import { RateLimitService } from '../../../common/rate-limit/rate-limit.service';
import { PaymentNotificationsService } from './payment-notifications.service';

// Rota pública chamada pelo provedor (Fase 4, PR-C). O aviso não é assinado:
// quem autentica é o token da empresa no endereço (D25).
@Controller('payment-notifications')
export class PaymentNotificationsController {
  constructor(
    private readonly notifications: PaymentNotificationsService,
    private readonly rateLimit: RateLimitService,
  ) {}

  @Post(':provider/:companyId/:token')
  @HttpCode(200)
  async receive(
    @Param('provider') provider: string,
    @Param('companyId') companyId: string,
    @Param('token') token: string,
    @Body() body: unknown,
    @Req() req: Request,
  ) {
    await this.rateLimit.consume([
      {
        name: 'payment-notification:ip',
        value: req.ip ?? 'desconhecido',
        limit: envLimit('RATE_LIMIT_PAYMENT_NOTIFICATION_PER_IP', 300),
      },
    ]);
    await this.notifications.receive(provider, companyId, token, body);
    return { received: true };
  }
}
