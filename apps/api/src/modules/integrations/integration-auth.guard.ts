import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as argon2 from 'argon2';
import type { Request } from 'express';
import type { StorefrontScope } from '@erp-mafa/storefront-contracts';
import { AppError } from '../../common/errors/app-error';
import { envLimit } from '../../common/rate-limit/rate-limit.guard';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { ChannelPrincipal } from './channel-principal';
import {
  REQUIRED_SCOPE,
  REQUIRES_IDEMPOTENCY,
} from './channel-route.decorators';
import { fingerprint, parseCredential } from './credential';

const unauthorized = (code: string, message: string) =>
  new AppError(code, message, HttpStatus.UNAUTHORIZED);

const LAST_USED_RESOLUTION_MS = 60_000;

// Porta das rotas de canal (ADR-0008, decisão 3; Fase 1, PR-D).
// - Só aceita credencial de canal: token de usuário recebe 401.
// - A credencial é lida do banco em TODA requisição, então a revogação vale
//   na seguinte, em qualquer instância.
// - O argon2 roda uma vez por instância e credencial; depois, a instância
//   compara só a impressão SHA-256 do segredo já verificado.
// - Preenche request.user com a empresa da credencial: o
//   TenantTransactionInterceptor abre a transação com RLS (decisão 9).
@Injectable()
export class IntegrationAuthGuard implements CanActivate {
  private readonly verified = new Map<string, string>();

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: ChannelPrincipal }>();

    const [scheme, token] = (req.header('authorization') ?? '').split(' ');
    const parsed = scheme === 'Bearer' && token ? parseCredential(token) : null;
    if (!parsed)
      throw unauthorized(
        'CHANNEL_CREDENTIAL_REQUIRED',
        'Esta rota aceita só credencial de canal.',
      );

    const client = await this.prisma.integrationClient.findUnique({
      where: { prefix: parsed.prefix },
    });
    if (!client || !(await this.secretMatches(client, parsed.secret)))
      throw unauthorized('CHANNEL_CREDENTIAL_INVALID', 'Credencial inválida.');
    if (client.revokedAt)
      throw unauthorized(
        'CHANNEL_CREDENTIAL_REVOKED',
        'Esta credencial foi revogada.',
      );

    await this.rateLimit.consume([
      {
        name: 'channel:credential',
        value: client.id,
        limit: envLimit('RATE_LIMIT_CHANNEL_PER_CREDENTIAL', 600),
      },
    ]);

    const scope = this.reflector.get<StorefrontScope | undefined>(
      REQUIRED_SCOPE,
      context.getHandler(),
    );
    if (!scope || !client.scopes.includes(scope))
      throw new AppError(
        'CHANNEL_SCOPE_MISSING',
        'Esta credencial não tem permissão para esta rota.',
        HttpStatus.FORBIDDEN,
      );

    if (
      this.reflector.get<boolean | undefined>(
        REQUIRES_IDEMPOTENCY,
        context.getHandler(),
      ) &&
      !req.header('idempotency-key')
    )
      throw new AppError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Envie o cabeçalho Idempotency-Key.',
        HttpStatus.BAD_REQUEST,
        'Idempotency-Key',
      );

    await this.touch(client.id, client.lastUsedAt);

    req.user = {
      companyId: client.companyId,
      channel: client.channel,
      scopes: client.scopes as StorefrontScope[],
      integrationClientId: client.id,
    };
    return true;
  }

  private async secretMatches(
    client: { id: string; secretHash: string },
    secret: string,
  ) {
    const print = fingerprint(secret);
    if (this.verified.get(client.id) === print) return true;
    if (!(await argon2.verify(client.secretHash, secret))) return false;
    this.verified.set(client.id, print);
    return true;
  }

  // Último uso com resolução de 1 minuto: evita uma escrita por requisição.
  private async touch(id: string, lastUsedAt: Date | null) {
    const now = Date.now();
    if (lastUsedAt && now - lastUsedAt.getTime() < LAST_USED_RESOLUTION_MS)
      return;
    await this.prisma.integrationClient.update({
      where: { id },
      data: { lastUsedAt: new Date(now) },
    });
  }
}
