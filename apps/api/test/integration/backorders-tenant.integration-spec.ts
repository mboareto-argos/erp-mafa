/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OnlineOrdersService } from '../../src/modules/sales/orders/online-orders.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { getAccountBalance } from './utils/finance-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

type Session = Awaited<ReturnType<typeof registerCompany>>;

// Fase 3, PR-G (ADR-0005, itens 3 a 5; ADR-0022, itens 5, 7 e 8; D19):
// encomenda ligada à compra, recebimento reservado para o pedido, envio só
// com a mercadoria reservada e prazo de 15 dias úteis nas obrigações.
describe('Encomenda do pedido online (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let orders: OnlineOrdersService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const DAY = 86_400_000;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    orders = app.get(OnlineOrdersService);
  });

  afterAll(async () => {
    await app.close();
  });

  // Perfume a R$ 200,00 no site, sem estoque e aceitando encomenda; Santo
  // André atendida; Pix ligado a uma conta; credencial com pedidos.
  async function setup(owner: Session) {
    counter += 1;
    const token = owner.accessToken;
    const product = await createProduct(app, token, {
      name: `Oud ${counter}`,
    });
    const variantId = product.variants[0].id as string;
    await http()
      .post(`/api/v1/catalog/products/${product.id}/reprice`)
      .set(auth(token))
      .send({ productVariantId: variantId, salePrice: 200, reason: 'preço' })
      .expect(201);
    await http()
      .patch(`/api/v1/catalog/products/${product.id}`)
      .set(auth(token))
      .send({
        slug: `oud-${counter}-${Date.now()}`,
        shortDescription: 'Oud e rosa.',
      })
      .expect(200);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/images`)
      .set(auth(token))
      .send({ url: `/uploads/teste/oud-${counter}.jpg`, role: 'frasco' })
      .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${product.id}/channels/site`)
      .set(auth(token))
      .send({ published: true })
      .expect(200);
    await http()
      .patch(`/api/v1/catalog/products/${product.id}/variants/${variantId}`)
      .set(auth(token))
      .send({ acceptsBackorder: true })
      .expect(200);
    const settings = await http()
      .get('/api/v1/delivery/settings')
      .set(auth(token))
      .expect(200);
    await http()
      .put('/api/v1/delivery/settings')
      .set(auth(token))
      .send({
        ...settings.body,
        areas: [
          {
            city: 'Santo André',
            state: 'SP',
            cepStart: '09000001',
            cepEnd: '09299999',
          },
        ],
      })
      .expect(200);
    const account = await http()
      .post('/api/v1/financial-accounts')
      .set(auth(token))
      .send({ name: `Conta ${counter}` })
      .expect(201);
    const pix = await createPaymentMethod(app, token, {
      type: 'pix',
      name: `Pix ${counter}`,
      financialAccountId: account.body.id,
    });
    const client = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(token))
      .send({
        name: `Site ${counter}`,
        scopes: ['catalog:read', 'orders:read', 'orders:write'],
      })
      .expect(201);
    return {
      variantId,
      accountId: account.body.id as string,
      pixId: pix.id as string,
      key: client.body.credential as string,
    };
  }

  async function paidOrder(
    owner: Session,
    ctx: Awaited<ReturnType<typeof setup>>,
    quantity: number,
    paidAt?: Date,
  ) {
    counter += 1;
    const created = await http()
      .post('/api/v1/storefront/orders')
      .set(auth(ctx.key))
      .set('Idempotency-Key', `pedido-${counter}`)
      .send({
        externalReference: `ref-${counter}`,
        customer: {
          name: 'Bia Lima',
          email: `bia${counter}@example.com`,
          whatsapp: '11977776666',
        },
        shippingAddress: {
          cep: '09010000',
          street: 'Rua A',
          number: '1',
          district: 'Centro',
          city: 'Santo André',
          state: 'SP',
        },
        items: [
          { productVariantId: ctx.variantId, quantity, unitPrice: '200.00' },
        ],
      })
      .expect(201);
    const id = await prisma.withTenant(owner.company.id, async () => {
      const order = await prisma.onlineOrder.findFirstOrThrow({
        where: { companyId: owner.company.id, number: created.body.number },
      });
      return order.id;
    });
    const amount = (200 * quantity).toFixed(2);
    if (paidAt)
      await prisma.withTenant(owner.company.id, () =>
        orders.registerPayment(
          {
            companyId: owner.company.id,
            userId: owner.user.id,
            roleName: 'owner',
            permissions: [],
          },
          id,
          { paymentMethodId: ctx.pixId, amount, feeAmount: '0' },
          paidAt,
        ),
      );
    else
      await http()
        .post(`/api/v1/orders/${id}/payments`)
        .set(auth(owner.accessToken))
        .send({ paymentMethodId: ctx.pixId, amount, feeAmount: '0' })
        .expect(201);
    const detail = await http()
      .get(`/api/v1/orders/${id}`)
      .set(auth(owner.accessToken))
      .expect(200);
    return {
      id,
      number: created.body.number as number,
      saleItemId: detail.body.sale.items[0].id as string,
      fulfillment: created.body.items[0].fulfillment as string,
    };
  }

  async function openPurchase(
    token: string,
    variantId: string,
    quantity: number,
  ) {
    const purchase = await http()
      .post('/api/v1/purchasing/purchases')
      .set(auth(token))
      .send({
        items: [
          {
            productVariantId: variantId,
            quantity,
            unitCostOriginCurrency: 110,
          },
        ],
      })
      .expect(201);
    await http()
      .post(`/api/v1/purchasing/purchases/${purchase.body.id}/order`)
      .set(auth(token))
      .expect(201);
    return {
      purchaseId: purchase.body.id as string,
      purchaseItemId: purchase.body.items[0].id as string,
    };
  }

  const receive = (
    token: string,
    purchaseId: string,
    purchaseItemId: string,
    quantity: number,
  ) =>
    http()
      .post(`/api/v1/purchasing/purchases/${purchaseId}/receive`)
      .set(auth(token))
      .send({ items: [{ purchaseItemId, quantityReceived: quantity }] })
      .expect(201);

  const link = (
    token: string,
    orderId: string,
    saleItemId: string,
    purchaseItemId: string,
  ) =>
    http()
      .post(`/api/v1/orders/${orderId}/items/${saleItemId}/link`)
      .set(auth(token))
      .send({ purchaseItemId });

  const balance = async (token: string, variantId: string) => {
    const balances = await http()
      .get('/api/v1/inventory/balances')
      .set(auth(token))
      .expect(200);
    const row = (
      balances.body as {
        productVariantId: string;
        quantityAvailable: string;
        quantityReserved: string;
      }[]
    ).find((item) => item.productVariantId === variantId);
    return {
      available: Number(row?.quantityAvailable ?? 0),
      reserved: Number(row?.quantityReserved ?? 0),
    };
  };

  it('encomenda de ponta a ponta: compra ligada, recebimento reservado para o pedido, envio com receita uma vez', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const ctx = await setup(owner);
    const order = await paidOrder(owner, ctx, 2);
    expect(order.fulfillment).toBe('on_order');

    // Pago, a encomenda não mexe em estoque nem receita; o envio espera.
    expect(await balance(token, ctx.variantId)).toEqual({
      available: 0,
      reserved: 0,
    });
    const blocked = await http()
      .post(`/api/v1/orders/${order.id}/status`)
      .set(auth(token))
      .send({ status: 'shipped' })
      .expect(409);
    expect(blocked.body.error.code).toBe('ORDER_ITEMS_PENDING');

    // A equipe compra 3 e liga a compra ao item do pedido.
    const { purchaseId, purchaseItemId } = await openPurchase(
      token,
      ctx.variantId,
      3,
    );
    const options = await http()
      .get(`/api/v1/orders/${order.id}/backorders`)
      .set(auth(token))
      .expect(200);
    expect(options.body.items).toEqual([
      expect.objectContaining({
        saleItemId: order.saleItemId,
        quantity: '2',
        freeStock: '0',
        purchaseItemId: null,
        purchases: [
          expect.objectContaining({ purchaseItemId, purchaseId, open: '3' }),
        ],
      }),
    ]);
    await link(token, order.id, order.saleItemId, purchaseItemId).expect(201);
    const linked = await http()
      .get(`/api/v1/orders/${order.id}`)
      .set(auth(token))
      .expect(200);
    expect(linked.body.sale.items[0]).toMatchObject({
      fulfillment: 'on_order',
      purchaseItemId,
      purchase: { id: purchaseId, status: 'ordered' },
    });

    // Chegou 1 de 2: não dá para o item inteiro, fica livre.
    await receive(token, purchaseId, purchaseItemId, 1);
    expect(await balance(token, ctx.variantId)).toEqual({
      available: 1,
      reserved: 0,
    });
    // Chegaram mais 2: o pedido leva 2 e sobra 1 livre.
    await receive(token, purchaseId, purchaseItemId, 2);
    expect(await balance(token, ctx.variantId)).toEqual({
      available: 1,
      reserved: 2,
    });
    const reserved = await http()
      .get(`/api/v1/orders/${order.id}`)
      .set(auth(token))
      .expect(200);
    expect(reserved.body).toMatchObject({
      backorderDueAt: null,
      sale: { status: 'reserved', items: [{ fulfillment: 'reserved' }] },
    });
    // A reserva do pedido não expira.
    const reservations = await prisma.withTenant(owner.company.id, () =>
      prisma.stockReservation.findMany({
        where: { saleId: reserved.body.sale.id, status: 'active' },
      }),
    );
    expect(reservations.map((item) => item.expiresAt)).toEqual([null]);

    // Envio: receita e CMV uma vez, sem nova entrada de caixa.
    await http()
      .post(`/api/v1/orders/${order.id}/status`)
      .set(auth(token))
      .send({ status: 'shipped' })
      .expect(201);
    const sale = await http()
      .get(`/api/v1/sales/${reserved.body.sale.id}`)
      .set(auth(token))
      .expect(200);
    expect(sale.body).toMatchObject({ status: 'confirmed', total: '400' });
    expect(Number(sale.body.cmvCalculated)).toBe(220);
    expect(await getAccountBalance(app, token, ctx.accountId)).toBe('400');
    expect(await balance(token, ctx.variantId)).toEqual({
      available: 1,
      reserved: 0,
    });
  });

  it('ligação limitada ao que falta receber; reserva direto do estoque', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const ctx = await setup(owner);
    const first = await paidOrder(owner, ctx, 2);
    const second = await paidOrder(owner, ctx, 2);
    const { purchaseItemId } = await openPurchase(token, ctx.variantId, 3);

    await link(token, first.id, first.saleItemId, purchaseItemId).expect(201);
    const short = await link(
      token,
      second.id,
      second.saleItemId,
      purchaseItemId,
    ).expect(409);
    expect(short.body.error).toMatchObject({
      code: 'PURCHASE_ITEM_INSUFFICIENT',
      details: { open: '1', needed: '2' },
    });
    // Religar o mesmo item não conta a si mesmo.
    await link(token, first.id, first.saleItemId, purchaseItemId).expect(201);

    // Compra de outro produto não serve.
    const other = await createProduct(app, token, { name: 'Outro' });
    const wrong = await openPurchase(token, other.variants[0].id as string, 5);
    const invalid = await link(
      token,
      second.id,
      second.saleItemId,
      wrong.purchaseItemId,
    ).expect(400);
    expect(invalid.body.error.code).toBe('INVALID_PURCHASE_ITEM');

    // Sem estoque livre, reservar do estoque é recusado.
    const empty = await http()
      .post(`/api/v1/orders/${second.id}/items/${second.saleItemId}/reserve`)
      .set(auth(token))
      .expect(409);
    expect(empty.body.error.code).toBe('STOCK_INSUFFICIENT');

    // Entrou estoque por outra compra: a equipe reserva para o pedido.
    await receiveStock(app, token, ctx.variantId, 2, 100);
    await http()
      .post(`/api/v1/orders/${second.id}/items/${second.saleItemId}/reserve`)
      .set(auth(token))
      .expect(201);
    const detail = await http()
      .get(`/api/v1/orders/${second.id}`)
      .set(auth(token))
      .expect(200);
    expect(detail.body.sale).toMatchObject({
      status: 'reserved',
      items: [{ fulfillment: 'reserved' }],
    });
    // O item já reservado não espera mais encomenda.
    const again = await http()
      .post(`/api/v1/orders/${second.id}/items/${second.saleItemId}/reserve`)
      .set(auth(token))
      .expect(409);
    expect(again.body.error.code).toBe('ITEM_NOT_ON_ORDER');

    // Pedido não pago não liga compra.
    const unpaid = await http()
      .post('/api/v1/storefront/orders')
      .set(auth(ctx.key))
      .set('Idempotency-Key', 'nao-pago')
      .send({
        externalReference: 'nao-pago',
        customer: {
          name: 'Caio',
          email: 'caio@example.com',
          whatsapp: '11966665555',
        },
        shippingAddress: {
          cep: '09010000',
          street: 'Rua B',
          number: '2',
          district: 'Centro',
          city: 'Santo André',
          state: 'SP',
        },
        items: [
          { productVariantId: ctx.variantId, quantity: 1, unitPrice: '200.00' },
        ],
      })
      .expect(201);
    const unpaidId = await prisma.withTenant(
      owner.company.id,
      async () =>
        await prisma.onlineOrder.findFirstOrThrow({
          where: { companyId: owner.company.id, number: unpaid.body.number },
          include: { sale: { include: { items: true } } },
        }),
    );
    const notWaiting = await link(
      token,
      unpaidId.id,
      unpaidId.sale.items[0].id,
      purchaseItemId,
    ).expect(409);
    expect(notWaiting.body.error.code).toBe('ORDER_NOT_WAITING_GOODS');
  });

  it('prazo de 15 dias úteis: encomenda vencida em destaque nas obrigações; cancelamento reembolsa tudo', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const ctx = await setup(owner);
    const old = await paidOrder(owner, ctx, 1, new Date(Date.now() - 30 * DAY));
    const recent = await paidOrder(owner, ctx, 1);

    const obligations = await http()
      .get('/api/v1/reporting/obligations')
      .set(auth(token))
      .expect(200);
    expect(obligations.body.overdueBackorders).toBe(1);
    const byNumber = (number: number) =>
      obligations.body.items.find(
        (item: { onlineOrderNumber: number }) =>
          item.onlineOrderNumber === number,
      );
    expect(byNumber(old.number)).toMatchObject({
      onlineOrderId: old.id,
      backorderOverdue: true,
    });
    expect(byNumber(recent.number)).toMatchObject({ backorderOverdue: false });
    expect(Date.parse(byNumber(recent.number).backorderDueAt)).toBeGreaterThan(
      Date.now() + 14 * DAY,
    );

    const list = await http()
      .get('/api/v1/orders?status=paid')
      .set(auth(token))
      .expect(200);
    expect(
      list.body.items.find((item: { id: string }) => item.id === old.id),
    ).toMatchObject({ hasOnOrderItems: true, backorderOverdue: true });

    // Vencida, a equipe cancela com reembolso integral (D19).
    await http()
      .post(`/api/v1/orders/${old.id}/cancel`)
      .set(auth(token))
      .send({ reason: 'Fornecedor não entregou no prazo' })
      .expect(201);
    expect(await getAccountBalance(app, token, ctx.accountId)).toBe('200');
    const after = await http()
      .get('/api/v1/reporting/obligations')
      .set(auth(token))
      .expect(200);
    expect(after.body.overdueBackorders).toBe(0);
    expect(after.body.total).toBe('200');
  });

  it('isolamento: outra empresa não vê nem liga a encomenda', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const ctxA = await setup(a);
    const ctxB = await setup(b);
    const order = await paidOrder(a, ctxA, 1);
    const purchaseB = await openPurchase(b.accessToken, ctxB.variantId, 2);

    await http()
      .get(`/api/v1/orders/${order.id}/backorders`)
      .set(auth(b.accessToken))
      .expect(404);
    await link(
      b.accessToken,
      order.id,
      order.saleItemId,
      purchaseB.purchaseItemId,
    ).expect(404);
    // A compra de B não serve ao pedido de A.
    const foreign = await link(
      a.accessToken,
      order.id,
      order.saleItemId,
      purchaseB.purchaseItemId,
    ).expect(400);
    expect(foreign.body.error.code).toBe('INVALID_PURCHASE_ITEM');
  });
});
