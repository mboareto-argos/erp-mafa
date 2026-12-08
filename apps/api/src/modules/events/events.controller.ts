import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { OutboxEventStatus } from '@prisma/client';
import { parsePage, skipTake } from '../../common/pagination/pagination';
import { CurrentTenant } from '../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../tenancy/permissions.guard';
import { RequirePermission } from '../tenancy/require-permission.decorator';
import { OutboxService } from './outbox.service';

const STATUSES: OutboxEventStatus[] = [
  'pending',
  'delivered',
  'failed',
  'discarded',
];

// ADR-0013, item 2: evento falho visível para a equipe, com reenvio.
@Controller('integrations/events')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class EventsController {
  constructor(private readonly outbox: OutboxService) {}

  @Get()
  @RequirePermission('manage_integrations')
  async list(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const request = parsePage(page ?? '1', pageSize) ?? {
      page: 1,
      pageSize: 20,
    };
    const result = await this.outbox.list(
      tenant.companyId,
      STATUSES.includes(status as OutboxEventStatus)
        ? (status as OutboxEventStatus)
        : undefined,
      skipTake(request),
    );
    return { ...result, ...request };
  }

  @Post(':id/retry')
  @RequirePermission('manage_integrations')
  retry(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Param('id') id: string,
  ) {
    return this.outbox.retry(tenant, id);
  }
}
