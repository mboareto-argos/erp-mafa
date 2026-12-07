import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { IdempotencyService } from '../../idempotency/idempotency.service';
import { FractioningService } from './fractioning.service';
import {
  fractionSchema,
  openBottleSchema,
  reverseSchema,
  type FractionDto,
  type OpenBottleDto,
  type ReverseDto,
} from './fractioning.schema';

// Fase 2, PR-E (ADR-0006): fracionamento mexe em estoque, como montar kit
// (adjust_stock); consultar pede view_inventory.
@Controller('inventory/fractioning')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class FractioningController {
  constructor(
    private readonly fractioning: FractioningService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('products/:productId')
  @RequirePermission('view_inventory')
  list(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.fractioning.list(tenant.companyId, productId);
  }

  @Post('bottles')
  @RequirePermission('adjust_stock')
  open(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(openBottleSchema)) dto: OpenBottleDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotency.execute(
      tenant.companyId,
      `fractioning.open:${dto.productVariantId}`,
      idempotencyKey,
      () => this.fractioning.open(tenant, dto),
    );
  }

  @Post('bottles/:bottleId/fraction')
  @RequirePermission('adjust_stock')
  fraction(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('bottleId', ParseUUIDPipe) bottleId: string,
    @Body(new ZodValidationPipe(fractionSchema)) dto: FractionDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotency.execute(
      tenant.companyId,
      `fractioning.fraction:${bottleId}:${JSON.stringify(dto)}`,
      idempotencyKey,
      () => this.fractioning.fraction(tenant, bottleId, dto),
    );
  }

  @Post('operations/:operationId/reverse')
  @RequirePermission('adjust_stock')
  reverse(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('operationId', ParseUUIDPipe) operationId: string,
    @Body(new ZodValidationPipe(reverseSchema)) dto: ReverseDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.idempotency.execute(
      tenant.companyId,
      `fractioning.reverse:${operationId}:${dto.quantity}`,
      idempotencyKey,
      () => this.fractioning.reverse(tenant, operationId, dto),
    );
  }
}
