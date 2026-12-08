/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import { CustomerAdvancesService } from '../../src/modules/sales/advances/customer-advances.service';
import { SiteSalesService } from '../../src/modules/sales/site/site-sales.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { getAccountBalance } from './utils/finance-helpers';
import { switchRole } from './utils/role-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

type Session = Awaited<ReturnType<typeof registerCompany>>;

// Fase 3, PR-E (ADR-0021, itens 2 a 4; ADR-0014; plano, seção 4): o
// adiantamento entra no caixa como obrigação de entrega, fora da receita; a
// venda confirmada consome o saldo sem nova entrada de caixa; o cancelamento
// reembolsa; a perda do fracionamento entra na DRE.
describe('Adiantamento do cliente e DRE (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let advances: CustomerAdvancesService;
  let site: SiteSalesService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const DAY = 86_400_000;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    advances = app.get(CustomerAdvancesService);
    site = app.get(SiteSalesService);
  });

  afterAll(async () => {
    await app.close();
  });

  // Perfume a R$ 200,00 publicado no site, com custo de R$ 120,00, e uma
  // forma Pix ligada à conta do provedor.
  async function setup(owner: Session, stock = 1) {
    counter += 1;
    const token = owner.accessToken;
    const product = await createProduct(app, token, {
      name: `Hawas ${counter}`,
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
        slug: `hawas-${counter}-${Date.now()}`,
        shortDescription: 'Maçã e âmbar.',
      })
      .expect(200);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/images`)
      .set(auth(token))
      .send({ url: `/uploads/teste/hawas-${counter}.jpg`, role: 'frasco' })
      .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${product.id}/channels/site`)
      .set(auth(token))
      .send({ published: true })
      .expect(200);
    if (stock > 0) await receiveStock(app, token, variantId, stock, 120);
    const account = await http()
      .post('/api/v1/financial-accounts')
      .set(auth(token))
      .send({ name: `Provedor a liquidar ${counter}` })
      .expect(201);
    const pix = await createPaymentMethod(app, token, {
      type: 'pix',
      name: `Pix do site ${counter}`,
      financialAccountId: account.body.id,
    });
    return {
      variantId,
      accountId: account.body.id as string,
      pixId: pix.id as string,
    };
  }

  const companyOf = (owner: Session) => owner.company.id;

  const placeOrder = (owner: Session, variantId: string) =>
    prisma.withTenant(companyOf(owner), () =>
      site.place(companyOf(owner), [
        { productVariantId: variantId, quantity: 1, unitPrice: '200' },
      ]),
    );

  const pay = (
    owner: Session,
    saleId: string,
    pixId: string,
    extra: { occurredAt?: Date; amount?: string } = {},
  ) =>
    prisma.withTenant(companyOf(owner), () =>
      prisma.$transaction((tx) =>
        advances.credit(tx, {
          companyId: companyOf(owner),
          saleId,
          amount: extra.amount ?? '200',
          paymentMethodId: pixId,
          feeAmount: '8.40',
          reference: 'E2E-PIX-001',
          occurredAt: extra.occurredAt,
        }),
      ),
    );

  const dre = async (token: string, from: Date, to: Date) => {
    const response = await http()
      .get(
        `/api/v1/reporting/dre?from=${from.toISOString()}&to=${to.toISOString()}`,
      )
      .set(auth(token))
      .expect(200);
    return response.body;
  };

  const obligations = async (token: string) => {
    const response = await http()
      .get('/api/v1/reporting/obligations')
      .set(auth(token))
      .expect(200);
    return response.body;
  };

  const balanceOf = (owner: Session, saleId: string) =>
    prisma.withTenant(companyOf(owner), () =>
      prisma.customerAdvance.findUniqueOrThrow({ where: { saleId } }),
    );

  it('exemplo da seção 4: tarifa no período da aprovação, receita e CMV só no shipped', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, accountId, pixId } = await setup(owner);

    const order = await placeOrder(owner, variantId);
    const paidAt = new Date(Date.now() - 10 * DAY);
    await pay(owner, order.sale.id, pixId, { occurredAt: paidAt });

    // Entre a aprovação e o shipped: caixa +191,60, obrigação de 200,00 e a
    // reserva deixa de expirar.
    expect(await getAccountBalance(app, token, accountId)).toBe('191.6');
    const open = await obligations(token);
    expect(open.total).toBe('200');
    expect(open.items).toEqual([
      expect.objectContaining({
        saleId: order.sale.id,
        balance: '200',
        ageDays: 10,
        channel: 'site',
      }),
    ]);
    expect(open.buckets[1]).toMatchObject({
      label: '8 a 15 dias',
      count: 1,
      total: '200',
    });
    const reservation = await prisma.withTenant(companyOf(owner), () =>
      prisma.stockReservation.findFirstOrThrow({
        where: { saleId: order.sale.id },
      }),
    );
    expect(reservation.expiresAt).toBeNull();
    const dashboard = await http()
      .get(
        `/api/v1/reporting/dashboard?from=${new Date(Date.now() - DAY).toISOString()}&to=${new Date().toISOString()}`,
      )
      .set(auth(token))
      .expect(200);
    expect(dashboard.body.deliveryObligations).toBe('200');

    // DRE do período da aprovação: só a tarifa.
    const approvalPeriod = await dre(
      token,
      new Date(paidAt.getTime() - DAY),
      new Date(paidAt.getTime() + DAY),
    );
    expect(approvalPeriod).toMatchObject({
      grossRevenue: '0',
      cmv: '0',
      paymentFees: '8.4',
      netProfit: '-8.4',
    });

    // Confirmação (shipped): quitada pelo adiantamento, sem nova entrada.
    const confirmed = await http()
      .post(`/api/v1/sales/${order.sale.id}/confirm`)
      .set(auth(token))
      .send({ payments: [] })
      .expect(201);
    expect(confirmed.body).toMatchObject({
      status: 'confirmed',
      total: '200',
      cmvCalculated: '120',
      payments: [],
    });
    expect(await getAccountBalance(app, token, accountId)).toBe('191.6');
    expect((await obligations(token)).total).toBe('0');
    expect((await balanceOf(owner, order.sale.id)).balance.toString()).toBe(
      '0',
    );

    const today = await dre(
      token,
      new Date(Date.now() - DAY),
      new Date(Date.now() + DAY),
    );
    expect(today).toMatchObject({
      grossRevenue: '200',
      cmv: '120',
      paymentFees: '0',
      grossProfit: '80',
      netProfit: '80',
    });
  });

  it('cancelamento antes do shipped zera a obrigação e reembolsa, sem receita; a tarifa fica', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, accountId, pixId } = await setup(owner);

    const order = await placeOrder(owner, variantId);
    await pay(owner, order.sale.id, pixId);
    await http()
      .post(`/api/v1/sales/${order.sale.id}/cancel`)
      .set(auth(token))
      .expect(201)
      .expect((res) => expect(res.body.status).toBe('cancelled'));

    expect(await getAccountBalance(app, token, accountId)).toBe('-8.4');
    expect((await obligations(token)).total).toBe('0');
    const movements = await prisma.withTenant(companyOf(owner), () =>
      prisma.financialTransaction.findMany({
        where: { financialAccountId: accountId },
        orderBy: { createdAt: 'asc' },
        select: { originType: true, amount: true },
      }),
    );
    expect(
      movements.map((row) => [row.originType, row.amount.toString()]),
    ).toEqual([
      ['customer_advance', '191.6'],
      ['customer_refund', '-200'],
    ]);
    expect(
      await dre(token, new Date(Date.now() - DAY), new Date(Date.now() + DAY)),
    ).toMatchObject({ grossRevenue: '0', paymentFees: '8.4' });
    // A reserva voltou ao estoque.
    const balance = await prisma.withTenant(companyOf(owner), () =>
      prisma.stockBalance.findFirstOrThrow({
        where: { productVariantId: variantId },
      }),
    );
    expect(balance.quantityAvailable.toString()).toBe('1');
  });

  it('reembolso parcial respeita o pago; após a confirmação, o cancelamento devolve o consumido', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, accountId, pixId } = await setup(owner);
    const order = await placeOrder(owner, variantId);
    await pay(owner, order.sale.id, pixId);

    const refund = (amount: string) =>
      prisma.withTenant(companyOf(owner), () =>
        prisma.$transaction((tx) =>
          advances.refund(tx, {
            companyId: companyOf(owner),
            saleId: order.sale.id,
            amount,
            afterSale: false,
            reason: 'Cliente desistiu de parte',
            reference: 'EST-1',
          }),
        ),
      );
    await refund('50');
    expect((await balanceOf(owner, order.sale.id)).balance.toString()).toBe(
      '150',
    );
    await expect(refund('160')).rejects.toMatchObject({
      code: 'REFUND_EXCEEDS_PAID',
      details: { available: '150' },
    });
    // Mais pagamento do que o total da venda é recusado.
    await expect(
      pay(owner, order.sale.id, pixId, { amount: '60' }),
    ).rejects.toMatchObject({ code: 'ADVANCE_EXCEEDS_TOTAL' });

    // O saldo de 150 não quita 200: a confirmação pede o resto.
    await http()
      .post(`/api/v1/sales/${order.sale.id}/confirm`)
      .set(auth(token))
      .send({ payments: [{ paymentMethodId: pixId, amount: 60 }] })
      .expect(400)
      .expect((res) =>
        expect(res.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH'),
      );
    await http()
      .post(`/api/v1/sales/${order.sale.id}/confirm`)
      .set(auth(token))
      .send({ payments: [{ paymentMethodId: pixId, amount: 50 }] })
      .expect(201);
    // 191,60 − 50 (reembolso) + 50 (pagamento na confirmação, sem tarifa).
    expect(await getAccountBalance(app, token, accountId)).toBe('191.6');

    // Cancelar a venda confirmada devolve o consumido (150) como reembolso
    // e estorna o pagamento de 50 como antes.
    await http()
      .post(`/api/v1/sales/${order.sale.id}/cancel`)
      .set(auth(token))
      .expect(201);
    expect(await getAccountBalance(app, token, accountId)).toBe('-8.4');
    const refunds = await prisma.withTenant(companyOf(owner), () =>
      prisma.customerAdvanceMovement.findMany({
        where: { type: { in: ['refund', 'refund_after_sale'] } },
        orderBy: { createdAt: 'asc' },
        select: { type: true, amount: true, reason: true },
      }),
    );
    expect(refunds.map((row) => [row.type, row.amount.toString()])).toEqual([
      ['refund', '50'],
      ['refund_after_sale', '150'],
    ]);
  });

  it('perda do fracionamento entra na DRE do mês e não muda o custo dos decants', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const product = await createProduct(app, token, { name: 'Asad' });
    const frascoId = product.variants[0].id as string;
    await http()
      .patch(`/api/v1/catalog/products/${product.id}/variants/${frascoId}`)
      .set(auth(token))
      .send({ type: 'frasco', volumeMl: 100 })
      .expect(200);
    const decant = await http()
      .post(`/api/v1/catalog/products/${product.id}/variants`)
      .set(auth(token))
      .send({
        skuVariant: `${product.sku}-D5`,
        type: 'decant',
        volumeMl: 5,
        salePrice: 29.9,
      })
      .expect(201);
    await receiveStock(app, token, frascoId, 1, 150);
    const bottle = await http()
      .post('/api/v1/inventory/fractioning/bottles')
      .set(auth(token))
      .send({ productVariantId: frascoId })
      .expect(201);
    const result = await http()
      .post(`/api/v1/inventory/fractioning/bottles/${bottle.body.id}/fraction`)
      .set(auth(token))
      .send({
        decantVariantId: decant.body.id,
        quantity: 10,
        lossMl: 5,
        lossReason: 'Respingo',
      })
      .expect(201);
    expect(result.body.operation).toMatchObject({
      unitCost: '7.5',
      lossCost: '7.5',
    });

    const report = await dre(
      token,
      new Date(Date.now() - DAY),
      new Date(Date.now() + DAY),
    );
    expect(report).toMatchObject({
      cmv: '0',
      fractioningLosses: '7.5',
      grossProfit: '-7.5',
      netProfit: '-7.5',
    });

    // Reverter não devolve a perda.
    await http()
      .post(
        `/api/v1/inventory/fractioning/operations/${result.body.operation.id}/reverse`,
      )
      .set(auth(token))
      .send({ quantity: 10 })
      .expect(201);
    expect(
      (await dre(token, new Date(Date.now() - DAY), new Date(Date.now() + DAY)))
        .fractioningLosses,
    ).toBe('7.5');
  });

  it('isolamento entre empresas e permissão do relatório de obrigações', async () => {
    const owner = await registerCompany(app);
    const other = await registerCompany(app);
    const { variantId, pixId } = await setup(owner);
    const order = await placeOrder(owner, variantId);
    await pay(owner, order.sale.id, pixId);

    // Outra empresa não registra pagamento na venda alheia nem vê a obrigação.
    await expect(
      prisma.withTenant(companyOf(other), () =>
        prisma.$transaction((tx) =>
          advances.credit(tx, {
            companyId: companyOf(other),
            saleId: order.sale.id,
            amount: '10',
            paymentMethodId: pixId,
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: 'SALE_NOT_FOUND' });
    expect((await obligations(other.accessToken)).total).toBe('0');
    const leaked = await prisma.withTenant(companyOf(other), () =>
      prisma.customerAdvanceMovement.count(),
    );
    expect(leaked).toBe(0);

    const salesToken = await switchRole(app, owner, 'sales');
    await http()
      .get('/api/v1/reporting/obligations')
      .set(auth(salesToken))
      .expect(403);
  });
});
