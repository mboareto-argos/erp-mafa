import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../events/outbox.service';
import { CurrentTenant } from '../tenancy/current-tenant.decorator';
import { JwtAuthGuard } from '../tenancy/jwt-auth.guard';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import { PermissionsGuard } from '../tenancy/permissions.guard';
import { RequirePermission } from '../tenancy/require-permission.decorator';

const channelSettingsSchema = z
  .object({ publishOlfactoryReferences: z.boolean() })
  .strict();
type ChannelSettingsDto = z.infer<typeof channelSettingsSchema>;

// Fase 2, PR-F (ADR-0019, item 6): o que o canal pode mostrar. A liberação de
// referências a marcas de terceiros começa desligada, espera a validação
// jurídica e é só do proprietário (manage_integrations, D9 da Fase 1).
@Controller('integrations/settings')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class IntegrationSettingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  @Get()
  @RequirePermission('manage_integrations')
  get(@CurrentTenant() tenant: CurrentTenantContext) {
    return this.prisma.company.findUniqueOrThrow({
      where: { id: tenant.companyId },
      select: { publishOlfactoryReferences: true },
    });
  }

  @Patch()
  @RequirePermission('manage_integrations')
  update(
    @CurrentTenant() tenant: CurrentTenantContext,
    @Body(new ZodValidationPipe(channelSettingsSchema)) dto: ChannelSettingsDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.company.findUniqueOrThrow({
        where: { id: tenant.companyId },
        select: { publishOlfactoryReferences: true },
      });
      const after = await tx.company.update({
        where: { id: tenant.companyId },
        data: { publishOlfactoryReferences: dto.publishOlfactoryReferences },
        select: { publishOlfactoryReferences: true },
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'company.channel_settings_updated',
        entityType: 'company',
        entityId: tenant.companyId,
        beforeData: before,
        afterData: after,
      });
      // Fase 5, PR-B: as referências entram ou saem das fichas do site.
      if (
        before.publishOlfactoryReferences !== after.publishOlfactoryReferences
      )
        await this.outbox.catalogChangedByProfiles(tx, tenant.companyId, {
          references: { some: {} },
        });
      return after;
    });
  }
}
