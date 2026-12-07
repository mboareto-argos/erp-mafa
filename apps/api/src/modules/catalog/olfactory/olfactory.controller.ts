import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { JwtAuthGuard } from '../../tenancy/jwt-auth.guard';
import { PermissionsGuard } from '../../tenancy/permissions.guard';
import { RequirePermission } from '../../tenancy/require-permission.decorator';
import { CurrentTenant } from '../../tenancy/current-tenant.decorator';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { OlfactoryTermsService } from './olfactory-terms.service';
import { OlfactoryProfilesService } from './olfactory-profiles.service';
import {
  createTermSchema,
  saveProfileSchema,
  termKindSchema,
  updateTermSchema,
  type CreateTermDto,
  type SaveProfileDto,
  type UpdateTermDto,
} from './olfactory.schema';

// Fase 2, PR-D: listas da curadoria.
@Controller('catalog/olfactory-terms')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OlfactoryTermsController {
  constructor(private readonly terms: OlfactoryTermsService) {}

  @Get()
  @RequirePermission('view_catalog')
  list(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Query('kind', new ZodValidationPipe(termKindSchema.optional()))
    kind?: CreateTermDto['kind'],
  ) {
    return this.terms.list(tenant.companyId, kind);
  }

  @Post()
  @RequirePermission('manage_catalog')
  create(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(createTermSchema)) dto: CreateTermDto,
  ) {
    return this.terms.create(tenant, dto);
  }

  @Patch(':termId')
  @RequirePermission('manage_catalog')
  update(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('termId', ParseUUIDPipe) termId: string,
    @Body(new ZodValidationPipe(updateTermSchema)) dto: UpdateTermDto,
  ) {
    return this.terms.update(tenant, termId, dto);
  }
}

// Fase 2, PR-D: ficha olfativa do produto.
@Controller('catalog/products/:productId/olfactory-profile')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OlfactoryProfileController {
  constructor(private readonly profiles: OlfactoryProfilesService) {}

  @Get()
  @RequirePermission('view_catalog')
  get(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.profiles.get(tenant.companyId, productId);
  }

  @Put()
  @RequirePermission('manage_catalog')
  save(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body(new ZodValidationPipe(saveProfileSchema)) dto: SaveProfileDto,
  ) {
    return this.profiles.save(tenant, productId, dto);
  }

  // ADR-0019, item 4: só o proprietário aprova.
  @Post('approve')
  @RequirePermission('approve_olfactory_profile')
  approve(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.profiles.approve(tenant, productId);
  }
}
