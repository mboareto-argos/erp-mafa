import { HttpStatus, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import { generateCredential } from './credential';
import type { CreateIntegrationClientDto } from './dto/create-integration-client.schema';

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

  async revoke(tenant: CurrentTenantContext, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const client = await tx.integrationClient.findFirst({
        where: { id, companyId: tenant.companyId },
        select: PUBLIC_FIELDS,
      });
      if (!client)
        throw new AppError(
          'INTEGRATION_CLIENT_NOT_FOUND',
          'Credencial não encontrada.',
          HttpStatus.NOT_FOUND,
        );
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
