/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import {
  Controller,
  Headers,
  INestApplication,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { PrismaService } from '../../src/prisma/prisma.service';
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service';
import { IntegrationsModule } from '../../src/modules/integrations/integrations.module';
import { IntegrationAuthGuard } from '../../src/modules/integrations/integration-auth.guard';
import {
  RequireIdempotency,
  RequireScope,
} from '../../src/modules/integrations/channel-route.decorators';
import {
  CurrentChannel,
  type ChannelPrincipal,
} from '../../src/modules/integrations/channel-principal';
import {
  CREDENTIAL_PATTERN,
  storefrontPingResponseSchema,
} from '@erp-mafa/storefront-contracts';
import { registerCompany } from './utils/auth-helpers';
import { switchRole } from './utils/role-helpers';

// O segredo pode ter "_": separa pelo formato da credencial, não pelo "_".
const secretOf = (credential: string) =>
  CREDENTIAL_PATTERN.exec(credential)![2];

// Rota de canal com efeito, só para teste: ainda não existe rota de canal
// com efeito na Fase 1, mas a idempotência obrigatória já precisa ser
// provada (ADR-0008, decisão 6).
@Controller('storefront/__test')
@UseGuards(IntegrationAuthGuard)
class ChannelEffectTestController {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('effect')
  @RequireScope('orders:write')
  @RequireIdempotency()
  effect(
    @CurrentChannel() channel: ChannelPrincipal,
    @Headers('idempotency-key') key: string,
  ) {
    return this.idempotency.execute(
      channel.companyId,
      'test.channel_effect',
      key,
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
        const log = await this.prisma.auditLog.create({
          data: {
            companyId: channel.companyId,
            action: 'test.channel_effect',
            entityType: 'test',
            origin: 'storefront',
          },
        });
        return { effectId: log.id };
      },
    );
  }
}

@Module({
  imports: [IntegrationsModule],
  controllers: [ChannelEffectTestController],
})
class ChannelEffectTestModule {}

describe('Porta de canal (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const server = () => app.getHttpServer();
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ChannelEffectTestModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createCredential(
    accessToken: string,
    scopes: string[] = ['catalog:read'],
  ) {
    const res = await request(server())
      .post('/api/v1/integrations/clients')
      .set(bearer(accessToken))
      .send({ name: 'Site MAFA', scopes })
      .expect(201);
    return res.body as { id: string; prefix: string; credential: string };
  }

  describe('gestão pela equipe', () => {
    it('cria a credencial, mostra o segredo uma vez e audita sem o segredo', async () => {
      const owner = await registerCompany(app);
      const created = await createCredential(owner.accessToken);
      expect(created.credential).toMatch(
        /^mfs_[A-Za-z0-9]{12}_[A-Za-z0-9_-]{43}$/,
      );
      expect(created.credential).toContain(created.prefix);

      const list = await request(server())
        .get('/api/v1/integrations/clients')
        .set(bearer(owner.accessToken))
        .expect(200);
      expect(list.body).toHaveLength(1);
      const serialized = JSON.stringify(list.body);
      expect(serialized).not.toContain(secretOf(created.credential));
      expect(list.body[0].secretHash).toBeUndefined();
      expect(list.body[0].credential).toBeUndefined();

      const stored = await prisma.integrationClient.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(stored.secretHash.startsWith('$argon2id$')).toBe(true);

      const audit = await prisma.withTenant(owner.company.id, () =>
        prisma.auditLog.findMany({
          where: { entityType: 'integration_client', entityId: created.id },
        }),
      );
      expect(audit.map((a) => a.action)).toEqual([
        'integration_client.created',
      ]);
      expect(JSON.stringify(audit)).not.toContain(secretOf(created.credential));
    });

    it('só o proprietário gerencia credenciais', async () => {
      const owner = await registerCompany(app);
      const adminToken = await switchRole(app, owner, 'admin');
      await request(server())
        .get('/api/v1/integrations/clients')
        .set(bearer(adminToken))
        .expect(403);
      await request(server())
        .post('/api/v1/integrations/clients')
        .set(bearer(adminToken))
        .send({ name: 'Site', scopes: ['catalog:read'] })
        .expect(403);
    });

    it('outra empresa não lista nem revoga a credencial', async () => {
      const ownerA = await registerCompany(app);
      const ownerB = await registerCompany(app);
      const created = await createCredential(ownerA.accessToken);

      const listB = await request(server())
        .get('/api/v1/integrations/clients')
        .set(bearer(ownerB.accessToken))
        .expect(200);
      expect(listB.body).toEqual([]);

      await request(server())
        .patch(`/api/v1/integrations/clients/${created.id}/revoke`)
        .set(bearer(ownerB.accessToken))
        .expect(404);
      await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(created.credential))
        .expect(200);
    });
  });

  describe('rotas de canal', () => {
    it('o ping devolve só a empresa da própria credencial, no contrato', async () => {
      const ownerA = await registerCompany(app, { companyName: 'Loja A' });
      const ownerB = await registerCompany(app, { companyName: 'Loja B' });
      const credA = await createCredential(ownerA.accessToken);
      const credB = await createCredential(ownerB.accessToken);

      const pingA = await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(credA.credential))
        .expect(200);
      const pingB = await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(credB.credential))
        .expect(200);
      expect(storefrontPingResponseSchema.parse(pingA.body).company.name).toBe(
        'Loja A',
      );
      expect(pingB.body.company.name).toBe('Loja B');
      expect(Object.keys(pingA.body).sort()).toEqual(
        ['channel', 'company', 'ok', 'serverTime'].sort(),
      );
      expect(JSON.stringify(pingA.body)).not.toContain(ownerA.company.id);
    });

    it('token de usuário recebe 401 no canal, e credencial de canal 401 na equipe', async () => {
      const owner = await registerCompany(app);
      const created = await createCredential(owner.accessToken);

      const userOnChannel = await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(owner.accessToken))
        .expect(401);
      expect(userOnChannel.body.error.code).toBe('CHANNEL_CREDENTIAL_REQUIRED');

      for (const path of [
        '/api/v1/auth/me',
        '/api/v1/sales',
        '/api/v1/integrations/clients',
      ]) {
        const res = await request(server())
          .get(path)
          .set(bearer(created.credential))
          .expect(401);
        expect(res.body.error.code).toBe('CHANNEL_CREDENTIAL_NOT_ALLOWED');
      }

      await request(server()).get('/api/v1/storefront/ping').expect(401);
      const forged = `mfs_${created.prefix}_${'x'.repeat(43)}`;
      const wrong = await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(forged))
        .expect(401);
      expect(wrong.body.error.code).toBe('CHANNEL_CREDENTIAL_INVALID');
    });

    it('escopo ausente recebe 403', async () => {
      const owner = await registerCompany(app);
      const ordersOnly = await createCredential(owner.accessToken, [
        'orders:read',
      ]);
      const res = await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(ordersOnly.credential))
        .expect(403);
      expect(res.body.error.code).toBe('CHANNEL_SCOPE_MISSING');
    });

    it('credencial revogada é recusada já na requisição seguinte', async () => {
      const owner = await registerCompany(app);
      const created = await createCredential(owner.accessToken);
      await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(created.credential))
        .expect(200);

      const revoked = await request(server())
        .patch(`/api/v1/integrations/clients/${created.id}/revoke`)
        .set(bearer(owner.accessToken))
        .expect(200);
      expect(revoked.body.revokedAt).toBeTruthy();

      const res = await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(created.credential))
        .expect(401);
      expect(res.body.error.code).toBe('CHANNEL_CREDENTIAL_REVOKED');

      const audit = await prisma.withTenant(owner.company.id, () =>
        prisma.auditLog.count({
          where: { action: 'integration_client.revoked', entityId: created.id },
        }),
      );
      expect(audit).toBe(1);
    });

    it('registra o último uso', async () => {
      const owner = await registerCompany(app);
      const created = await createCredential(owner.accessToken);
      await request(server())
        .get('/api/v1/storefront/ping')
        .set(bearer(created.credential))
        .expect(200);
      const stored = await prisma.integrationClient.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(stored.lastUsedAt).toBeTruthy();
    });

    it('o limite por credencial devolve 429', async () => {
      const previous = process.env.RATE_LIMIT_CHANNEL_PER_CREDENTIAL;
      process.env.RATE_LIMIT_CHANNEL_PER_CREDENTIAL = '2';
      try {
        const owner = await registerCompany(app);
        const created = await createCredential(owner.accessToken);
        const statuses: number[] = [];
        for (let i = 0; i < 3; i += 1) {
          const res = await request(server())
            .get('/api/v1/storefront/ping')
            .set(bearer(created.credential));
          statuses.push(res.status);
        }
        expect(statuses).toEqual([200, 200, 429]);
      } finally {
        if (previous === undefined)
          delete process.env.RATE_LIMIT_CHANNEL_PER_CREDENTIAL;
        else process.env.RATE_LIMIT_CHANNEL_PER_CREDENTIAL = previous;
      }
    });

    it('o segredo nunca vai para o log', async () => {
      const owner = await registerCompany(app);
      process.env.LOG_REQUESTS = 'true';
      const written: string[] = [];
      const spy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: string | Uint8Array) => {
          written.push(String(chunk));
          return true;
        });
      let credential = '';
      try {
        credential = (await createCredential(owner.accessToken)).credential;
        await request(server())
          .get('/api/v1/storefront/ping')
          .set(bearer(credential))
          .expect(200);
        await new Promise((resolve) => setImmediate(resolve));
      } finally {
        spy.mockRestore();
        delete process.env.LOG_REQUESTS;
      }
      const output = written.join('');
      expect(output).toContain('/api/v1/storefront/ping');
      expect(output).toContain('integrationClientId');
      expect(output).not.toContain(secretOf(credential));
    });
  });

  describe('idempotência obrigatória', () => {
    it('sem Idempotency-Key, a rota com efeito recusa com 400', async () => {
      const owner = await registerCompany(app);
      const created = await createCredential(owner.accessToken, [
        'orders:write',
      ]);
      const res = await request(server())
        .post('/api/v1/storefront/__test/effect')
        .set(bearer(created.credential))
        .expect(400);
      expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });

    it('duas requisições simultâneas iguais: um efeito e a mesma resposta', async () => {
      const owner = await registerCompany(app);
      const created = await createCredential(owner.accessToken, [
        'orders:write',
      ]);
      const send = () =>
        request(server())
          .post('/api/v1/storefront/__test/effect')
          .set(bearer(created.credential))
          .set('Idempotency-Key', 'pedido-123');

      const [first, second] = await Promise.all([send(), send()]);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(first.body).toEqual(second.body);

      const effects = await prisma.withTenant(owner.company.id, () =>
        prisma.auditLog.count({ where: { action: 'test.channel_effect' } }),
      );
      expect(effects).toBe(1);
    });
  });
});
