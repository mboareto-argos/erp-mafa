/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { storefrontDeliveryCheckResponseSchema } from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { switchRole } from './utils/role-helpers';

// Fase 3, PR-B (ADR-0011; D15, D20): área atendida, prazo e custo
// logístico. O canal só vê se o CEP é atendido e o prazo; nunca o custo.
describe('Entrega: área atendida, prazo e custo logístico (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  const ABC = {
    minDays: 5,
    maxDays: 10,
    logisticsCost: '15,00',
    areas: [
      {
        city: 'Santo André',
        state: 'sp',
        cepStart: '09000-001',
        cepEnd: '09299-999',
      },
      {
        city: 'São Bernardo do Campo',
        state: 'SP',
        cepStart: '09600001',
        cepEnd: '09899999',
      },
    ],
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function credential(token: string) {
    const response = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(token))
      .send({ name: 'Site', scopes: ['catalog:read'] })
      .expect(201);
    return response.body.credential as string;
  }

  const check = (key: string, cep: string) =>
    http()
      .get('/api/v1/storefront/delivery/check')
      .query({ cep })
      .set(auth(key));

  it('empresa nova começa sem área atendida, com prazo de 5 a 10 dias e custo zero', async () => {
    const owner = await registerCompany(app);
    const settings = await http()
      .get('/api/v1/delivery/settings')
      .set(auth(owner.accessToken))
      .expect(200);
    expect(settings.body).toEqual({
      minDays: 5,
      maxDays: 10,
      logisticsCost: '0',
      // Fase 3, PR-D (D13, D14).
      reservationMinutes: 30,
      maxPerOrder: 3,
      areas: [],
    });

    const key = await credential(owner.accessToken);
    const response = await check(key, '09010-000').expect(200);
    expect(response.body).toEqual({
      cep: '09010000',
      served: false,
      city: null,
      state: null,
      minBusinessDays: 5,
      maxBusinessDays: 10,
    });
  });

  it('grava a configuração com auditoria, atende só os CEPs das faixas e nunca mostra o custo no canal', async () => {
    const owner = await registerCompany(app);
    const saved = await http()
      .put('/api/v1/delivery/settings')
      .set(auth(owner.accessToken))
      .send({ ...ABC, minDays: 3, maxDays: 7 })
      .expect(200);
    expect(saved.body).toEqual({
      minDays: 3,
      maxDays: 7,
      logisticsCost: '15',
      reservationMinutes: 30,
      maxPerOrder: 3,
      areas: [
        {
          city: 'Santo André',
          state: 'SP',
          cepStart: '09000001',
          cepEnd: '09299999',
        },
        {
          city: 'São Bernardo do Campo',
          state: 'SP',
          cepStart: '09600001',
          cepEnd: '09899999',
        },
      ],
    });

    const audit = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.findFirst({
        where: {
          companyId: owner.company.id,
          action: 'company.delivery_settings_updated',
        },
      }),
    );
    expect(audit?.afterData).toMatchObject({ logisticsCost: '15', minDays: 3 });

    const key = await credential(owner.accessToken);
    const inside = await check(key, '09600-001').expect(200);
    expect(storefrontDeliveryCheckResponseSchema.parse(inside.body)).toEqual({
      cep: '09600001',
      served: true,
      city: 'São Bernardo do Campo',
      state: 'SP',
      minBusinessDays: 3,
      maxBusinessDays: 7,
    });
    expect(JSON.stringify(inside.body)).not.toMatch(/cost|15/i);

    // Mauá não foi incluída nesta configuração; São Paulo capital também não.
    expect((await check(key, '09310000').expect(200)).body.served).toBe(false);
    expect((await check(key, '01310100').expect(200)).body.served).toBe(false);
    // Limites da faixa contam como atendidos.
    expect((await check(key, '09299999').expect(200)).body.served).toBe(true);
    expect((await check(key, '09300000').expect(200)).body.served).toBe(false);

    const invalid = await check(key, '0900').expect(400);
    expect(invalid.body.error.code).toBe('INVALID_CEP');
    await http()
      .get('/api/v1/storefront/delivery/check')
      .set(auth(key))
      .expect(400);

    // A credencial de canal não entra nas rotas de configuração da equipe.
    await http().get('/api/v1/delivery/settings').set(auth(key)).expect(401);
  });

  it('recusa faixas sobrepostas, prazo invertido e custo inválido, sem mudar nada', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send(ABC)
      .expect(200);

    const overlap = await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send({
        ...ABC,
        areas: [
          ...ABC.areas,
          {
            city: 'Duplicada',
            state: 'SP',
            cepStart: '09200000',
            cepEnd: '09300000',
          },
        ],
      })
      .expect(400);
    expect(overlap.body.error.message).toMatch(/se sobrepõem/);

    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send({ ...ABC, minDays: 10, maxDays: 5 })
      .expect(400);
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send({ ...ABC, logisticsCost: '-1' })
      .expect(400);
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send({
        ...ABC,
        areas: [{ ...ABC.areas[0], cepStart: '09299999', cepEnd: '09000001' }],
      })
      .expect(400);

    const current = await http()
      .get('/api/v1/delivery/settings')
      .set(auth(token))
      .expect(200);
    expect(current.body.areas).toHaveLength(2);
    expect(current.body.logisticsCost).toBe('15');
  });

  it('isola as empresas e exige permissão para gravar', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(a.accessToken))
      .send(ABC)
      .expect(200);

    // B não vê nem usa a área de A, nem pela API da equipe nem pelo canal.
    const bSettings = await http()
      .get('/api/v1/delivery/settings')
      .set(auth(b.accessToken))
      .expect(200);
    expect(bSettings.body.areas).toEqual([]);
    const bKey = await credential(b.accessToken);
    expect((await check(bKey, '09010000').expect(200)).body.served).toBe(false);
    const aKey = await credential(a.accessToken);
    expect((await check(aKey, '09010000').expect(200)).body.served).toBe(true);

    const bAreas = await prisma.withTenant(b.company.id, () =>
      prisma.deliveryArea.findMany({ where: { companyId: a.company.id } }),
    );
    expect(bAreas).toEqual([]);

    // Quem não gerencia as configurações da empresa não grava.
    const salesToken = await switchRole(app, a, 'sales');
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(salesToken))
      .send({ ...ABC, areas: [] })
      .expect(403);
  });
});
