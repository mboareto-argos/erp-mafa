import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import {
  createPromotionSchema,
  type CreatePromotionDto,
} from './dto/promotion.schema';
import { PromotionsService } from './promotions.service';

// Fase 3, PR-C (ADR-0018): promoções do site por variação.
@Controller('catalog/products/:productId/promotions')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  @RequirePermission('view_catalog')
  list(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
  ) {
    return this.promotions.list(tenant.companyId, productId);
  }

  @Post()
  @RequirePermission('manage_catalog')
  create(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(createPromotionSchema)) dto: CreatePromotionDto,
  ) {
    return this.promotions.create(tenant, productId, dto);
  }

  @Post(':promotionId/cancel')
  @RequirePermission('manage_catalog')
  cancel(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('promotionId') promotionId: string,
  ) {
    return this.promotions.cancel(tenant, productId, promotionId);
  }
}
