/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { storefrontCatalogResponseSchema } from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../src/prisma/prisma.service';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import {
  SiteSalesService,
  type SiteSaleItemInput,
} from '../../src/modules/sales/site/site-sales.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { switchRole } from './utils/role-helpers';
import { createCustomer, receiveStock } from './utils/sales-helpers';

// Fase 3, PR-D (ADR-0022, itens 2 a 5; D12, D13, D14): canal site na venda,
// preço sempre do ERP, reserva com validade e expiração preguiçosa,
// disponibilidade só por estado e limite por pedido.
describe('Venda do site (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let site: SiteSalesService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    site = app.get(SiteSalesService);
  });

  afterAll(async () => {
    await app.close();
  });

  // Variação publicada no site a R$ 300,00 (preço da loja).
  async function published(token: string) {
    counter += 1;
    const product = await createProduct(app, token, {
      name: `Khamrah ${counter}`,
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
        slug: `khamrah-${counter}-${Date.now()}`,
        shortDescription: 'Canela e tâmaras.',
      })
      .expect(200);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/images`)
      .set(auth(token))
      .send({ url: `/uploads/teste/khamrah-${counter}.jpg`, role: 'frasco' })
      .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${product.id}/channels/site`)
      .set(auth(token))
      .send({ published: true })
      .expect(200);
    return { productId: product.id as string, variantId };
  }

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

  const place = (companyId: string, items: SiteSaleItemInput[]) =>
    prisma.withTenant(companyId, () => site.place(companyId, items));

  const backorder = (
    token: string,
    productId: string,
    variantId: string,
    value: boolean,
  ) =>
    http()
      .patch(`/api/v1/catalog/products/${productId}/variants/${variantId}`)
      .set(auth(token))
      .send({ acceptsBackorder: value })
      .expect(200);

  const available = async (token: string, variantId: string) => {
    const balances = await http()
      .get('/api/v1/inventory/balances')
      .set(auth(token))
      .expect(200);
    const row = (
      balances.body as { productVariantId: string; quantityAvailable: string }[]
    ).find((item) => item.productVariantId === variantId);
    return row ? String(row.quantityAvailable) : '0';
  };

  it('o canal recebe só o estado e o limite por pedido, nunca o saldo', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId } = await published(token);
    const key = await credential(token);

    // Sem saldo e sem encomenda: indisponível.
    expect(await channelVariant(key, variantId)).toMatchObject({
      price: '300',
      availability: 'unavailable',
      maxPerOrder: 3,
    });

    await backorder(token, productId, variantId, true);
    expect((await channelVariant(key, variantId))?.availability).toBe(
      'on_order',
    );

    await receiveStock(app, token, variantId, 2, 120);
    const variant = await channelVariant(key, variantId);
    expect(variant?.availability).toBe('available');
    // O contrato é `strict`: nenhum campo de saldo, custo ou margem.
    expect(Object.keys(variant!).sort()).toEqual(
      [
        'availability',
        'delivery',
        'id',
        'maxPerOrder',
        'price',
        'promotionEndsAt',
        'referencePrice',
        'sku',
        'type',
        'volumeMl',
      ].sort(),
    );

    // O limite é da empresa e muda nas configurações de entrega.
    const settings = await http()
      .get('/api/v1/delivery/settings')
      .set(auth(token))
      .expect(200);
    expect(settings.body).toMatchObject({
      reservationMinutes: 30,
      maxPerOrder: 3,
    });
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send({
        ...settings.body,
        areas: [],
        reservationMinutes: 45,
        maxPerOrder: 5,
      })
      .expect(200);
    expect((await channelVariant(key, variantId))?.maxPerOrder).toBe(5);
  });

  it('preço sempre do ERP: divergente recusado com os valores atuais; limite por pedido', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const companyId = owner.company.id;
    const { variantId } = await published(token);
    await receiveStock(app, token, variantId, 5, 120);

    await expect(
      place(companyId, [
        { productVariantId: variantId, quantity: 1, unitPrice: '250.00' },
      ]),
    ).rejects.toMatchObject({
      code: 'PRICE_CHANGED',
      details: { items: [{ productVariantId: variantId, price: '300' }] },
    });
    await expect(
      place(companyId, [
        { productVariantId: variantId, quantity: 4, unitPrice: '300.00' },
      ]),
    ).rejects.toMatchObject({
      code: 'ORDER_LIMIT_EXCEEDED',
      details: { maxPerOrder: 3 },
    });
    await expect(
      place(companyId, [
        { productVariantId: variantId, quantity: 1.5, unitPrice: '300.00' },
      ]),
    ).rejects.toMatchObject({ code: 'ORDER_LIMIT_EXCEEDED' });

    // Nada foi gravado pelas recusas.
    expect(await available(token, variantId)).toBe('5');
    const sales = await prisma.withTenant(companyId, () =>
      prisma.sale.count({ where: { companyId, channel: 'site' } }),
    );
    expect(sales).toBe(0);
  });

  it('reserva com validade; vencida volta ao disponível sem o job, em consulta e em nova reserva', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const companyId = owner.company.id;
    const { variantId } = await published(token);
    const key = await credential(token);
    await receiveStock(app, token, variantId, 2, 120);

    const before = Date.now();
    const first = await place(companyId, [
      { productVariantId: variantId, quantity: 2, unitPrice: '300' },
    ]);
    expect(first.sale).toMatchObject({ channel: 'site', status: 'reserved' });
    expect(first.sale.total.toString()).toBe('600');
    expect(first.items).toEqual([
      expect.objectContaining({ fulfillment: 'reserved', unitPrice: '300' }),
    ]);
    const minutes = (first.reservationExpiresAt!.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThan(29.9);
    expect(minutes).toBeLessThan(30.5);
    expect((await channelVariant(key, variantId))?.availability).toBe(
      'unavailable',
    );
    expect(await available(token, variantId)).toBe('0');

    // A validade passa. Ninguém limpou: mesmo assim o estoque conta como
    // livre na consulta do canal e no saldo do ERP.
    await prisma.withTenant(
      companyId,
      () =>
        prisma.$executeRaw`UPDATE stock_reservations SET expires_at = now() - interval '1 minute' WHERE sale_id = ${first.sale.id}::uuid`,
    );
    expect((await channelVariant(key, variantId))?.availability).toBe(
      'available',
    );
    expect(await available(token, variantId)).toBe('2');

    // Nova reserva libera a vencida com movimento de liberação e reserva de
    // novo, sem o saldo passar do físico.
    const second = await place(companyId, [
      { productVariantId: variantId, quantity: 2, unitPrice: '300' },
    ]);
    expect(second.sale.status).toBe('reserved');
    const [reservations, balance, releases] = await prisma.withTenant(
      companyId,
      () =>
        Promise.all([
          prisma.stockReservation.findMany({
            where: { productVariantId: variantId },
            select: { saleId: true, status: true },
          }),
          prisma.stockBalance.findFirstOrThrow({
            where: { productVariantId: variantId },
          }),
          prisma.stockMovement.count({
            where: {
              productVariantId: variantId,
              type: 'release',
              originId: first.sale.id,
            },
          }),
        ]),
    );
    expect(reservations).toEqual(
      expect.arrayContaining([
        { saleId: first.sale.id, status: 'expired' },
        { saleId: second.sale.id, status: 'active' },
      ]),
    );
    expect(balance.quantityAvailable.toString()).toBe('0');
    expect(balance.quantityReserved.toString()).toBe('2');
    expect(releases).toBe(1);

    // A venda com reserva vencida não confirma por cima do estoque de outro.
    await expect(
      prisma.withTenant(companyId, () =>
        prisma.$transaction((tx) =>
          app.get(InventoryService).consumeReservation(tx, {
            companyId,
            productVariantId: variantId,
            saleId: first.sale.id,
            unitCost: 120,
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: 'RESERVATION_EXPIRED' });
  });

  it('duas compras da última unidade: um pedido e uma recusa; encomenda e pedido misto', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const companyId = owner.company.id;
    const last = await published(token);
    const other = await published(token);
    await receiveStock(app, token, last.variantId, 1, 120);

    const results = await Promise.allSettled([
      place(companyId, [
        { productVariantId: last.variantId, quantity: 1, unitPrice: '300' },
      ]),
      place(companyId, [
        { productVariantId: last.variantId, quantity: 1, unitPrice: '300' },
      ]),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r) => r.status === 'rejected');
    expect(refused?.reason).toMatchObject({ code: 'OUT_OF_STOCK' });
    expect(await available(token, last.variantId)).toBe('0');

    // Sem saldo e sem encomenda: recusado.
    await expect(
      place(companyId, [
        { productVariantId: other.variantId, quantity: 1, unitPrice: '300' },
      ]),
    ).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });

    // Aceitando encomenda: entra sem reserva, como rascunho.
    await backorder(token, other.productId, other.variantId, true);
    const onOrder = await place(companyId, [
      { productVariantId: other.variantId, quantity: 2, unitPrice: '300' },
    ]);
    expect(onOrder.sale.status).toBe('draft');
    expect(onOrder.reservationExpiresAt).toBeNull();
    expect(onOrder.items[0].fulfillment).toBe('on_order');

    // Pedido misto (ADR-0022, item 5): uma venda só; reserva só o disponível.
    await receiveStock(app, token, last.variantId, 1, 120);
    const mixed = await place(companyId, [
      { productVariantId: last.variantId, quantity: 1, unitPrice: '300' },
      { productVariantId: other.variantId, quantity: 1, unitPrice: '300' },
    ]);
    expect(mixed.sale.status).toBe('reserved');
    expect(
      mixed.items.map((item) => [item.productVariantId, item.fulfillment]),
    ).toEqual([
      [last.variantId, 'reserved'],
      [other.variantId, 'on_order'],
    ]);
    const mixedReservations = await prisma.withTenant(companyId, () =>
      prisma.stockReservation.findMany({ where: { saleId: mixed.sale.id } }),
    );
    expect(mixedReservations).toHaveLength(1);

    // A venda do site não é editada pela tela de vendas, e a tela de vendas
    // não cria venda do site.
    await http()
      .patch(`/api/v1/sales/${onOrder.sale.id}`)
      .set(auth(token))
      .send({
        channel: 'presencial',
        items: [
          { productVariantId: other.variantId, quantity: 1, unitPrice: 1 },
        ],
      })
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('SITE_SALE_LOCKED'));
    await http()
      .post('/api/v1/sales')
      .set(auth(token))
      .send({
        channel: 'site',
        items: [
          { productVariantId: other.variantId, quantity: 1, unitPrice: 1 },
        ],
      })
      .expect(400);
  });

  it('venda presencial continua igual: preço livre e reserva sem validade', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const companyId = owner.company.id;
    const { variantId } = await published(token);
    await receiveStock(app, token, variantId, 1, 120);
    const customer = await createCustomer(app, token);

    const sale = await http()
      .post('/api/v1/sales')
      .set(auth(token))
      .send({
        channel: 'presencial',
        customerId: customer.id,
        items: [{ productVariantId: variantId, quantity: 1, unitPrice: 199 }],
      })
      .expect(201);
    await http()
      .post(`/api/v1/sales/${sale.body.id}/reserve`)
      .set(auth(token))
      .expect(201);
    const reservation = await prisma.withTenant(companyId, () =>
      prisma.stockReservation.findFirstOrThrow({
        where: { saleId: sale.body.id },
      }),
    );
    expect(reservation.expiresAt).toBeNull();
    expect(reservation.status).toBe('active');
  });

  it('isolamento: outra empresa não vende nem vê a variação; permissão das configurações', async () => {
    const owner = await registerCompany(app);
    const other = await registerCompany(app);
    const { variantId } = await published(owner.accessToken);
    await receiveStock(app, owner.accessToken, variantId, 2, 120);
    const otherKey = await credential(other.accessToken);

    await expect(
      place(other.company.id, [
        { productVariantId: variantId, quantity: 1, unitPrice: '300' },
      ]),
    ).rejects.toMatchObject({ code: 'VARIANT_UNAVAILABLE' });
    expect(await channelVariant(otherKey, variantId)).toBeUndefined();

    const settings = await http()
      .get('/api/v1/delivery/settings')
      .set(auth(owner.accessToken))
      .expect(200);
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(owner.accessToken))
      .send({ ...settings.body, areas: [], maxPerOrder: 0 })
      .expect(400);
    const sales = await switchRole(app, owner, 'sales');
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(sales))
      .send({ ...settings.body, areas: [], maxPerOrder: 9 })
      .expect(403);
  });
});
