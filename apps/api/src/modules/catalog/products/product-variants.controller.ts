import {
  Body,
  Controller,
  Delete,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { ProductVariantsService } from './product-variants.service';
import {
  createVariantSchema,
  updateVariantSchema,
  type CreateVariantDto,
  type UpdateVariantDto,
} from './dto/variant.schema';

// Fase 2: variações gerenciáveis (ADR-0009, ADR-0019). A leitura vem junto do
// produto (GET /catalog/products/:id).
@Controller('catalog/products/:productId/variants')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductVariantsController {
  constructor(private readonly variants: ProductVariantsService) {}

  @Post()
  @RequirePermission('manage_catalog')
  create(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(createVariantSchema)) dto: CreateVariantDto,
  ) {
    return this.variants.create(tenant, productId, dto);
  }

  @Patch(':variantId')
  @RequirePermission('manage_catalog')
  update(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(updateVariantSchema)) dto: UpdateVariantDto,
  ) {
    return this.variants.update(tenant, productId, variantId, dto);
  }

  @Patch(':variantId/deactivate')
  @RequirePermission('manage_catalog')
  deactivate(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
  ) {
    return this.variants.setStatus(tenant, productId, variantId, 'inactive');
  }

  @Patch(':variantId/reactivate')
  @RequirePermission('manage_catalog')
  reactivate(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
  ) {
    return this.variants.setStatus(tenant, productId, variantId, 'active');
  }

  @Delete(':variantId/site-price')
  @RequirePermission('manage_catalog')
  clearSitePrice(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
  ) {
    return this.variants.clearSitePrice(tenant, productId, variantId);
  }
}
