import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import { generateWebhookSecret } from '../events/webhook-signature';
import { generateCredential } from './credential';
import type { CreateIntegrationClientDto } from './dto/create-integration-client.schema';
import type { SetWebhookDto } from './dto/webhook.schema';

// Campos que saem na gestão. Nunca o hash nem o segredo.
const PUBLIC_FIELDS = {
  id: true,
  name: true,
  channel: true,
  prefix: true,
  scopes: true,
  lastUsedAt: true,
  createdAt: true,
  revokedAt: true,
  webhookUrl: true,
  webhookUpdatedAt: true,
} as const;

// Gestão das credenciais de canal pela equipe (ADR-0008; permissão
// manage_integrations, só do proprietário — D9). A tabela não tem RLS
// (decisão D3), então TODA consulta aqui filtra pela empresa do token.
@Injectable()
export class IntegrationClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(companyId: string) {
    return this.prisma.integrationClient.findMany({
      where: { companyId },
      select: PUBLIC_FIELDS,
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(tenant: CurrentTenantContext, dto: CreateIntegrationClientDto) {
    const credential = generateCredential();
    const secretHash = await argon2.hash(credential.secret, {
      type: argon2.argon2id,
    });
    return this.prisma.$transaction(async (tx) => {
      const client = await tx.integrationClient.create({
        data: {
          companyId: tenant.companyId,
          channel: dto.channel,
          name: dto.name,
          prefix: credential.prefix,
          secretHash,
          scopes: dto.scopes,
          createdBy: tenant.userId,
        },
        select: PUBLIC_FIELDS,
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'integration_client.created',
        entityType: 'integration_client',
        entityId: client.id,
        afterData: {
          name: client.name,
          channel: client.channel,
          prefix: client.prefix,
          scopes: client.scopes,
        },
      });
      // A única vez em que o segredo sai da API.
      return { ...client, credential: credential.token };
    });
  }

  // D21; ADR-0023: grava o endereço e gera um segredo de assinatura novo a
  // cada vez (trocar o endereço também troca o segredo). O segredo sai só
  // nesta resposta.
  async setWebhook(
    tenant: CurrentTenantContext,
    id: string,
    dto: SetWebhookDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const client = await this.findActive(tx, tenant.companyId, id);
      const webhookSecret = generateWebhookSecret();
      const updated = await tx.integrationClient.update({
        where: { id },
        data: {
          webhookUrl: dto.url,
          webhookSecret,
          webhookUpdatedAt: new Date(),
        },
        select: PUBLIC_FIELDS,
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'integration_client.webhook_set',
        entityType: 'integration_client',
        entityId: id,
        beforeData: { webhookUrl: client.webhookUrl },
        afterData: { webhookUrl: dto.url },
      });
      return { ...updated, webhookSecret };
    });
  }

  /** Para de enviar; os pendentes são descartados pelo despachante. */
  async removeWebhook(tenant: CurrentTenantContext, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const client = await this.findActive(tx, tenant.companyId, id);
      if (!client.webhookUrl) return client;
      const updated = await tx.integrationClient.update({
        where: { id },
        data: {
          webhookUrl: null,
          webhookSecret: null,
          webhookUpdatedAt: new Date(),
        },
        select: PUBLIC_FIELDS,
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'integration_client.webhook_removed',
        entityType: 'integration_client',
        entityId: id,
        beforeData: { webhookUrl: client.webhookUrl },
        afterData: { webhookUrl: null },
      });
      return updated;
    });
  }

  private async findActive(
    tx: Prisma.TransactionClient,
    companyId: string,
    id: string,
  ) {
    const client = await this.find(tx, companyId, id);
    if (client.revokedAt)
      throw new AppError(
        'INTEGRATION_CLIENT_REVOKED',
        'Credencial revogada.',
        HttpStatus.CONFLICT,
      );
    return client;
  }

  private async find(
    tx: Prisma.TransactionClient,
    companyId: string,
    id: string,
  ) {
    const client = await tx.integrationClient.findFirst({
      where: { id, companyId },
      select: PUBLIC_FIELDS,
    });
    if (!client)
      throw new AppError(
        'INTEGRATION_CLIENT_NOT_FOUND',
        'Credencial não encontrada.',
        HttpStatus.NOT_FOUND,
      );
    return client;
  }

  async revoke(tenant: CurrentTenantContext, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const client = await this.find(tx, tenant.companyId, id);
      if (client.revokedAt) return client;
      const revoked = await tx.integrationClient.update({
        where: { id },
        data: { revokedAt: new Date(), revokedBy: tenant.userId },
        select: PUBLIC_FIELDS,
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'integration_client.revoked',
        entityType: 'integration_client',
        entityId: id,
        beforeData: { revokedAt: null },
        afterData: { revokedAt: revoked.revokedAt?.toISOString() ?? null },
      });
      return revoked;
    });
  }
}
