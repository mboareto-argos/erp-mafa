import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentTenant } from '../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../tenancy/permissions.guard';
import { RequirePermission } from '../tenancy/require-permission.decorator';
import { DeliveryService } from './delivery.service';
import {
  deliverySettingsSchema,
  type DeliverySettingsDto,
} from './dto/delivery-settings.schema';

// Fase 3, PR-B: configuração de entrega da empresa (ADR-0011).
@Controller('delivery/settings')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get()
  @RequirePermission('view_company_settings')
  get(@CurrentTenant() tenant: CurrentTenantContext) {
    return this.delivery.getSettings(tenant.companyId);
  }

  @Put()
  @RequirePermission('manage_company_settings')
  update(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(deliverySettingsSchema))
    dto: DeliverySettingsDto,
  ) {
    return this.delivery.updateSettings(tenant, dto);
  }
}
