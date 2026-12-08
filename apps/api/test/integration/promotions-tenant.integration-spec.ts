/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { storefrontCatalogResponseSchema } from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { switchRole } from './utils/role-helpers';

// Fase 3, PR-C (ADR-0018, itens 2, 3 e 5): promoção com período, preço de
// referência dos 30 dias anteriores calculado pelo ERP e preço final no canal.
describe('Promoções do site (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const DAY = 86_400_000;
  const inDays = (days: number) => new Date(Date.now() + days * DAY);
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  // Frasco publicado no site a R$ 300,00 (preço da loja).
  async function published(token: string) {
    counter += 1;
    const product = await createProduct(app, token, {
      name: `Yara ${counter}`,
    });
    const variantId = product.variants[0].id as string;
    await http()
      .post(`/api/v1/catalog/products/${product.id}/reprice`)
      .set(auth(token))
      .send({ productVariantId: variantId, salePrice: 300, reason: 'preço' })
      .expect(201);
    await http()
      .patch(`/api/v1/catalog/products/${product.id}`)
      .set(auth(token))
      .send({
        slug: `yara-${counter}-${Date.now()}`,
        shortDescription: 'Baunilha e frutas.',
      })
      .expect(200);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/images`)
      .set(auth(token))
      .send({ url: `/uploads/teste/yara-${counter}.jpg`, role: 'frasco' })
      .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${product.id}/channels/site`)
      .set(auth(token))
      .send({ published: true })
      .expect(200);
    return { productId: product.id as string, variantId };
  }

  // Leva todo o histórico de preço da variação 40 dias para trás, para existir
  // a janela de 30 dias do preço de referência.
  const ageHistory = (companyId: string, variantId: string) =>
    prisma.withTenant(
      companyId,
      () =>
        prisma.$executeRaw`UPDATE product_prices SET effective_from = effective_from - interval '40 days' WHERE product_variant_id = ${variantId}::uuid`,
    );

  async function credential(token: string) {
    const response = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(token))
      .send({ name: 'Site', scopes: ['catalog:read'] })
      .expect(201);
    return response.body.credential as string;
  }

  async function channelVariant(key: string, variantId: string) {
    const list = await http()
      .get('/api/v1/storefront/catalog/products')
      .set(auth(key))
      .expect(200);
    const parsed = storefrontCatalogResponseSchema.parse(list.body);
    return parsed.items
      .flatMap((item) => item.variants)
      .find((variant) => variant.id === variantId);
  }

  const create = (token: string, productId: string, body: object) =>
    http()
      .post(`/api/v1/catalog/products/${productId}/promotions`)
      .set(auth(token))
      .send(body);

  it('promoção válida muda o preço do canal e mostra o "de" calculado dos 30 dias anteriores', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId } = await published(token);
    const key = await credential(token);
    const priceRows = () =>
      prisma.withTenant(owner.company.id, () =>
        prisma.productPrice.count({ where: { productVariantId: variantId } }),
      );
    const rowsBefore = await priceRows();

    // Sem 30 dias de histórico: preço promocional, sem "de/por".
    const fresh = await create(token, productId, {
      productVariantId: variantId,
      promoPrice: '249,90',
      startsAt: new Date().toISOString(),
      endsAt: inDays(7).toISOString(),
      reason: 'Dia das Mães',
    }).expect(201);
    expect(await channelVariant(key, variantId)).toMatchObject({
      price: '249.9',
      referencePrice: null,
    });

    // Com histórico: o "de" é o menor preço praticado (R$ 300,00).
    await ageHistory(owner.company.id, variantId);
    const promoted = await channelVariant(key, variantId);
    expect(promoted).toMatchObject({ price: '249.9', referencePrice: '300' });
    expect(new Date(promoted!.promotionEndsAt!).getTime()).toBeCloseTo(
      inDays(7).getTime(),
      -4,
    );

    const list = await http()
      .get(`/api/v1/catalog/products/${productId}/promotions`)
      .set(auth(token))
      .expect(200);
    expect(list.body).toEqual([
      expect.objectContaining({
        id: fresh.body.id,
        promoPrice: '249.9',
        referencePrice: '300',
        status: 'ativa',
        reason: 'Dia das Mães',
      }),
    ]);

    // A promoção não mexe no histórico de preço do canal.
    expect(await priceRows()).toBe(rowsBefore);

    // Cancelada, o canal volta sozinho ao preço normal; fica registrada.
    await http()
      .post(
        `/api/v1/catalog/products/${productId}/promotions/${fresh.body.id}/cancel`,
      )
      .set(auth(token))
      .expect(201);
    expect(await channelVariant(key, variantId)).toMatchObject({
      price: '300',
      referencePrice: null,
      promotionEndsAt: null,
    });
    const audit = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.findMany({
        where: { entityId: fresh.body.id },
        select: { action: true },
        orderBy: { createdAt: 'asc' },
      }),
    );
    expect(audit.map((row) => row.action)).toEqual([
      'product_promotion.created',
      'product_promotion.cancelled',
    ]);
    await http()
      .post(
        `/api/v1/catalog/products/${productId}/promotions/${fresh.body.id}/cancel`,
      )
      .set(auth(token))
      .expect(409);
  });

  it('promoção agendada não muda o preço antes do início; promoção anterior entra no "de"', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId } = await published(token);
    await ageHistory(owner.company.id, variantId);
    const key = await credential(token);

    await create(token, productId, {
      productVariantId: variantId,
      promoPrice: '199.90',
      startsAt: new Date().toISOString(),
      endsAt: inDays(2).toISOString(),
    }).expect(201);
    const scheduled = await create(token, productId, {
      productVariantId: variantId,
      promoPrice: '259.90',
      startsAt: inDays(5).toISOString(),
      endsAt: inDays(9).toISOString(),
    }).expect(201);

    expect((await channelVariant(key, variantId))?.price).toBe('199.9');
    const list = await http()
      .get(`/api/v1/catalog/products/${productId}/promotions`)
      .set(auth(token))
      .expect(200);
    const later = (list.body as { id: string }[]).find(
      (item) => item.id === (scheduled.body as { id: string }).id,
    );
    // O menor preço praticado nos 30 dias antes do dia 5 é o da promoção de
    // R$ 199,90; R$ 259,90 não é desconto sobre ele, então não há "de".
    expect(later).toMatchObject({ status: 'agendada', referencePrice: null });
  });

  it('recusa sobreposição, período no passado e preço inválido; duas criações simultâneas não passam juntas', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId } = await published(token);
    const base = {
      productVariantId: variantId,
      promoPrice: '249.90',
      startsAt: inDays(1).toISOString(),
      endsAt: inDays(5).toISOString(),
    };
    await create(token, productId, base).expect(201);
    const overlap = await create(token, productId, {
      ...base,
      startsAt: inDays(4).toISOString(),
      endsAt: inDays(8).toISOString(),
    }).expect(409);
    expect(overlap.body.error.code).toBe('PROMOTION_OVERLAP');
    // Encostada no fim da anterior não se sobrepõe.
    await create(token, productId, {
      ...base,
      startsAt: inDays(5).toISOString(),
      endsAt: inDays(6).toISOString(),
    }).expect(201);

    await create(token, productId, {
      ...base,
      startsAt: inDays(-3).toISOString(),
      endsAt: inDays(-1).toISOString(),
    }).expect(400);
    await create(token, productId, {
      ...base,
      startsAt: inDays(-1).toISOString(),
      endsAt: inDays(20).toISOString(),
    }).expect(400);
    await create(token, productId, { ...base, promoPrice: '0' }).expect(400);
    await create(token, productId, {
      ...base,
      startsAt: inDays(9).toISOString(),
      endsAt: inDays(8).toISOString(),
    }).expect(400);

    const window = {
      ...base,
      startsAt: inDays(10).toISOString(),
      endsAt: inDays(12).toISOString(),
    };
    const results = await Promise.all([
      create(token, productId, window),
      create(token, productId, window),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  });

  it('isola as empresas e exige manage_catalog para criar e cancelar', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const { productId, variantId } = await published(a.accessToken);
    const promotion = await create(a.accessToken, productId, {
      productVariantId: variantId,
      promoPrice: '249.90',
      startsAt: new Date().toISOString(),
      endsAt: inDays(3).toISOString(),
    }).expect(201);

    await http()
      .get(`/api/v1/catalog/products/${productId}/promotions`)
      .set(auth(b.accessToken))
      .expect(404);
    await http()
      .post(
        `/api/v1/catalog/products/${productId}/promotions/${promotion.body.id}/cancel`,
      )
      .set(auth(b.accessToken))
      .expect(404);
    const leaked = await prisma.withTenant(b.company.id, () =>
      prisma.productPromotion.findMany({ where: { companyId: a.company.id } }),
    );
    expect(leaked).toEqual([]);

    const salesToken = await switchRole(app, a, 'sales');
    await http()
      .get(`/api/v1/catalog/products/${productId}/promotions`)
      .set(auth(salesToken))
      .expect(200);
    await create(salesToken, productId, {
      productVariantId: variantId,
      promoPrice: '199.90',
      startsAt: inDays(10).toISOString(),
      endsAt: inDays(11).toISOString(),
    }).expect(403);
    await http()
      .post(
        `/api/v1/catalog/products/${productId}/promotions/${promotion.body.id}/cancel`,
      )
      .set(auth(salesToken))
      .expect(403);
  });
});
