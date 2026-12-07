import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { FragranceLinesService } from './fragrance-lines.service';
import {
  createFragranceLineSchema,
  type CreateFragranceLineDto,
} from './fragrance-line.schema';

@Controller('catalog/fragrance-lines')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class FragranceLinesController {
  constructor(private readonly lines: FragranceLinesService) {}

  @Get()
  @RequirePermission('view_catalog')
  list(@CurrentTenant() tenant: CurrentTenantContext) {
    return this.lines.list(tenant.companyId);
  }

  @Post()
  @RequirePermission('manage_catalog')
  create(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(createFragranceLineSchema))
    dto: CreateFragranceLineDto,
  ) {
    return this.lines.create(tenant, dto);
  }
}
