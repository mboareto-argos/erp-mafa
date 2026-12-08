import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  storefrontDeliveryCheckResponseSchema,
  type StorefrontDeliveryCheckResponse,
} from '@erp-mafa/storefront-contracts';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import type { DeliverySettingsDto } from './dto/delivery-settings.schema';

const AREA_SELECT = {
  city: true,
  state: true,
  cepStart: true,
  cepEnd: true,
} as const;

// Fase 3, PR-B (ADR-0011; D15, D20): área atendida, prazo e custo logístico
// estimado. A área e o prazo saem no canal; o custo, nunca.
@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  getSettings(companyId: string) {
    return this.read(this.prisma, companyId);
  }

  private async read(client: Prisma.TransactionClient, companyId: string) {
    const [company, areas] = await Promise.all([
      client.company.findUniqueOrThrow({
        where: { id: companyId },
        select: {
          deliveryMinDays: true,
          deliveryMaxDays: true,
          logisticsCostEstimate: true,
          siteReservationMinutes: true,
          siteMaxPerOrder: true,
        },
      }),
      client.deliveryArea.findMany({
        where: { companyId },
        select: AREA_SELECT,
        orderBy: { cepStart: 'asc' },
      }),
    ]);
    return {
      minDays: company.deliveryMinDays,
      maxDays: company.deliveryMaxDays,
      logisticsCost: company.logisticsCostEstimate.toString(),
      reservationMinutes: company.siteReservationMinutes,
      maxPerOrder: company.siteMaxPerOrder,
      areas,
    };
  }

  async updateSettings(tenant: CurrentTenantContext, dto: DeliverySettingsDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const before = await this.read(tx, companyId);
      await tx.company.update({
        where: { id: companyId },
        data: {
          deliveryMinDays: dto.minDays,
          deliveryMaxDays: dto.maxDays,
          logisticsCostEstimate: new Prisma.Decimal(dto.logisticsCost),
          siteReservationMinutes: dto.reservationMinutes,
          siteMaxPerOrder: dto.maxPerOrder,
        },
      });
      await tx.deliveryArea.deleteMany({ where: { companyId } });
      if (dto.areas.length)
        await tx.deliveryArea.createMany({
          data: dto.areas.map((area) => ({
            companyId,
            city: area.city,
            state: area.state,
            cepStart: area.cepStart,
            cepEnd: area.cepEnd,
            createdBy: tenant.userId,
          })),
        });
      const after = await this.read(tx, companyId);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'company.delivery_settings_updated',
        entityType: 'company',
        entityId: companyId,
        beforeData: before,
        afterData: after,
      });
      return after;
    });
  }

  /** Consulta do canal: o CEP é atendido? Sem custo, sem a lista de faixas. */
  async check(
    companyId: string,
    rawCep: string | undefined,
  ): Promise<StorefrontDeliveryCheckResponse> {
    const cep = (rawCep ?? '').replace(/\D/g, '');
    if (!/^\d{8}$/.test(cep))
      throw new AppError(
        'INVALID_CEP',
        'Informe um CEP com 8 dígitos.',
        HttpStatus.BAD_REQUEST,
        'cep',
      );
    const [company, area] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { deliveryMinDays: true, deliveryMaxDays: true },
      }),
      this.servedArea(companyId, cep),
    ]);
    return storefrontDeliveryCheckResponseSchema.parse({
      cep,
      served: Boolean(area),
      city: area?.city ?? null,
      state: area?.state ?? null,
      minBusinessDays: company.deliveryMinDays,
      maxBusinessDays: company.deliveryMaxDays,
    });
  }

  /** Faixa que atende o CEP (8 dígitos), ou null. Usada também pelo pedido. */
  servedArea(companyId: string, cep: string) {
    return this.prisma.deliveryArea.findFirst({
      where: { companyId, cepStart: { lte: cep }, cepEnd: { gte: cep } },
      select: { city: true, state: true },
    });
  }
}
