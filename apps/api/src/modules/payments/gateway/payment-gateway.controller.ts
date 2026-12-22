import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import { ExternalPaymentsService } from './external-payments.service';

const configureSchema = z
  .object({
    handle: z.string().trim().min(1).max(61),
    // Sem valor, mantém a chave atual.
    apiKey: z.string().trim().min(8).max(200).optional(),
    settlementAccountId: z.string().uuid(),
    // Taxa em % de cada parcela que a loja paga, de 1x em diante (D27, D28).
    installmentRates: z.array(z.number().min(0).max(100)).min(1).max(12),
    active: z.boolean(),
  })
  .strict();
type ConfigureDto = z.infer<typeof configureSchema>;

// Fase 4, PR-D (ADR-0024): pagamento online para a equipe. A chave da API é
// só do proprietário (manage_integrations) e nunca volta na resposta.
@Controller('payment-gateway')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PaymentGatewayController {
  constructor(private readonly payments: ExternalPaymentsService) {}

  @Get('infinitepay')
  @RequirePermission('manage_integrations')
  async configuration(@CurrentTenant() tenant: CurrentTenantContext) {
    return {
      // Sem o endereço público, a cobrança é recusada (runbook, 3.2.2).
      ready: Boolean(process.env.API_PUBLIC_URL?.trim()),
      account: await this.payments.configuration(
        tenant.companyId,
        'infinitepay',
      ),
    };
  }

  @Put('infinitepay')
  @RequirePermission('manage_integrations')
  async configure(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(configureSchema)) dto: ConfigureDto,
  ) {
    await this.payments.configure(
      tenant.companyId,
      {
        provider: 'infinitepay',
        handle: dto.handle,
        apiKey: dto.apiKey,
        settlementAccountId: dto.settlementAccountId,
        maxInstallments: dto.installmentRates.length,
        feeSchedule: {
          pix: { rate: 0 },
          credit_card: Object.fromEntries(
            dto.installmentRates.map((rate, index) => [index + 1, { rate }]),
          ),
        },
        active: dto.active,
      },
      tenant.userId,
    );
    return this.configuration(tenant);
  }

  @Get('orders/:orderId')
  @RequirePermission('view_sales')
  forOrder(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('orderId') orderId: string,
  ) {
    return this.payments.listForStaff(tenant.companyId, orderId);
  }

  @Get('review')
  @RequirePermission('view_sales')
  review(@CurrentTenant() tenant: CurrentTenantContext) {
    return this.payments.needingReview(tenant.companyId);
  }

  @Get('to-settle')
  @RequirePermission('view_financial_accounts')
  toSettle(@CurrentTenant() tenant: CurrentTenantContext) {
    return this.payments.toSettle(tenant.companyId);
  }

  // Move dinheiro entre contas: mesma permissão da transferência.
  @Post('payments/:id/settle')
  @HttpCode(200)
  @RequirePermission('manage_financial_accounts')
  settle(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id') id: string,
  ) {
    return this.payments.settleByStaff(tenant.companyId, tenant.userId, id);
  }

  @Post('payments/:id/confirm-refund')
  @HttpCode(200)
  @RequirePermission('manage_sales')
  confirmRefund(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id') id: string,
  ) {
    return this.payments.confirmRefundByStaff(
      tenant.companyId,
      tenant.userId,
      id,
    );
  }
}
