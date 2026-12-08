import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { parsePage } from '../../../common/pagination/pagination';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { IdempotencyService } from '../../idempotency/idempotency.service';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import {
  cancelOrderSchema,
  moveOrderSchema,
  ORDER_STATUSES,
  registerOrderPaymentSchema,
  type CancelOrderDto,
  type MoveOrderDto,
  type RegisterOrderPaymentDto,
} from './online-orders.schemas';
import { OnlineOrdersService } from './online-orders.service';

// Fase 3, PR-F: tela Pedidos do ERP (ADR-0022, itens 6, 7 e 9).
@Controller('orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OnlineOrdersController {
  constructor(
    private readonly orders: OnlineOrdersService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('view_sales')
  list(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const filter = (ORDER_STATUSES as readonly string[]).includes(status ?? '')
      ? (status as (typeof ORDER_STATUSES)[number])
      : undefined;
    return this.orders.list(tenant.companyId, {
      status: filter,
      ...(parsePage(page ?? '1', pageSize) ?? { page: 1, pageSize: 20 }),
    });
  }

  @Get(':id')
  @RequirePermission('view_sales')
  get(@CurrentTenant() tenant: CurrentTenantContext, @Param('id') id: string) {
    return this.orders.get(tenant.companyId, id);
  }

  @Post(':id/payments')
  @RequirePermission('manage_sales')
  registerPayment(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(registerOrderPaymentSchema))
    dto: RegisterOrderPaymentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotency.execute(
      tenant.companyId,
      `orders.payment:${id}`,
      idempotencyKey,
      () => this.orders.registerPayment(tenant, id, dto),
    );
  }

  @Post(':id/status')
  @RequirePermission('manage_sales')
  move(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(moveOrderSchema)) dto: MoveOrderDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotency.execute(
      tenant.companyId,
      `orders.status:${id}:${dto.status}`,
      idempotencyKey,
      () => this.orders.moveTo(tenant, id, dto.status),
    );
  }

  @Post(':id/cancel')
  @RequirePermission('manage_sales')
  cancel(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cancelOrderSchema)) dto: CancelOrderDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotency.execute(
      tenant.companyId,
      `orders.cancel:${id}`,
      idempotencyKey,
      () => this.orders.cancelByStaff(tenant, id, dto),
    );
  }
}
