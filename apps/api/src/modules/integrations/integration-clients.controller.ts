import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentTenant } from '../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../tenancy/permissions.guard';
import { RequirePermission } from '../tenancy/require-permission.decorator';
import {
  createIntegrationClientSchema,
  type CreateIntegrationClientDto,
} from './dto/create-integration-client.schema';
import { IntegrationClientsService } from './integration-clients.service';

@Controller('integrations/clients')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class IntegrationClientsController {
  constructor(private readonly clients: IntegrationClientsService) {}

  @Get()
  @RequirePermission('manage_integrations')
  list(@CurrentTenant() tenant: CurrentTenantContext) {
    return this.clients.list(tenant.companyId);
  }

  @Post()
  @RequirePermission('manage_integrations')
  create(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(createIntegrationClientSchema))
    dto: CreateIntegrationClientDto,
  ) {
    return this.clients.create(tenant, dto);
  }

  @Patch(':id/revoke')
  @RequirePermission('manage_integrations')
  revoke(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.clients.revoke(tenant, id);
  }
}
