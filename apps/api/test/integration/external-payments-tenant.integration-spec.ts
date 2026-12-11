/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import { ExternalPaymentsService } from '../../src/modules/payments/gateway/external-payments.service';
import { FakePaymentProvider } from '../../src/modules/payments/gateway/fake-payment-provider';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { getAccountBalance } from './utils/finance-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

type Session = Awaited<ReturnType<typeof registerCompany>>;

// Tabela da InfinitePay no plano de 1 dia útil (plano da Fase 4, seção 5).
const FEES = {
  pix: { rate: 0 },
  credit_card: { '1': { rate: 4.2 }, '2': { rate: 6.09 }, '3': { rate: 7.01 } },
};

// Fase 4, PR-B (ADR-0007; D24, D27, D31): cobrança no provedor (falso),
// confirmação só pela consulta, adiantamento na conta "a liquidar",
// liquidação por transferência e divergências.
describe('Pagamento externo pelo provedor (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: ExternalPaymentsService;
  let fake: FakePaymentProvider;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    payments = app.get(ExternalPaymentsService);
    fake = app.get(FakePaymentProvider);
  });

  afterAll(async () => {
    await app.close();
  });

  // Perfume a R$ 200,00 publicado no site, Santo André atendida, credencial
  // do canal, conta "a liquidar" ligada à forma do provedor e conta do banco.
  async function setup(owner: Session, configure = true) {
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
      .send({ slug: `oud-${counter}-${Date.now()}`, shortDescription: 'Oud.' })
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
    await receiveStock(app, token, variantId, 5, 120);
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

    const toSettle = await http()
      .post('/api/v1/financial-accounts')
      .set(auth(token))
      .send({ name: `Provedor a liquidar ${counter}` })
      .expect(201);
    const bank = await http()
      .post('/api/v1/financial-accounts')
      .set(auth(token))
      .send({ name: `Banco ${counter}` })
      .expect(201);
    const method = await createPaymentMethod(app, token, {
      type: 'pix',
      name: `Pagamento online ${counter}`,
      financialAccountId: toSettle.body.id,
    });
    if (configure)
      await payments.configure(owner.company.id, {
        provider: 'fake',
        paymentMethodId: method.id,
        settlementAccountId: bank.body.id,
        feeSchedule: FEES,
        maxInstallments: 3,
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
      toSettleId: toSettle.body.id as string,
      bankId: bank.body.id as string,
      methodId: method.id as string,
      key: client.body.credential as string,
    };
  }

  async function newOrder(owner: Session, key: string, variantId: string) {
    const ref = `site-${Date.now()}-${Math.random()}`;
    const created = await http()
      .post('/api/v1/storefront/orders')
      .set(auth(key))
      .set('Idempotency-Key', ref)
      .send({
        externalReference: ref,
        customer: {
          name: 'Ana Souza',
          email: 'ana.souza@example.com',
          whatsapp: '(11) 98888-7777',
        },
        shippingAddress: {
          cep: '09010-000',
          street: 'Rua das Figueiras',
          number: '120',
          district: 'Jardim',
          city: 'Santo André',
          state: 'SP',
        },
        items: [
          { productVariantId: variantId, quantity: 1, unitPrice: '200.00' },
        ],
      })
      .expect(201);
    return prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrder.findFirstOrThrow({
        where: { companyId: owner.company.id, number: created.body.number },
      }),
    );
  }

  const order = (owner: Session, id: string) =>
    prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrder.findUniqueOrThrow({ where: { id } }),
    );

  const movements = (owner: Session, saleId: string) =>
    prisma.withTenant(owner.company.id, () =>
      prisma.customerAdvanceMovement.findMany({
        where: {
          companyId: owner.company.id,
          customerAdvance: { saleId },
        },
      }),
    );

  const paidTransitions = (owner: Session, orderId: string) =>
    prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrderStatusChange.count({
        where: { onlineOrderId: orderId, toStatus: 'paid' },
      }),
    );

  const balance = async (owner: Session, accountId: string) =>
    Number(await getAccountBalance(app, owner.accessToken, accountId));

  it('ciclo completo: cobrança, aprovação pela consulta, tarifa estimada, liquidação e repetição sem efeito', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const placed = await newOrder(owner, ctx.key, ctx.variantId);

    const charge = await payments.startCharge(owner.company.id, placed.id);
    expect(charge).toMatchObject({ provider: 'fake', amount: '200.00' });
    expect(charge.checkoutUrl).toMatch(/^https:\/\//);
    // D31: a cobrança vence junto com a reserva do pedido.
    expect(charge.expiresAt).toBe(placed.expiresAt!.toISOString());
    const sent = fake.lastCharge()!;
    expect(sent).toMatchObject({
      orderNumber: placed.number,
      maxInstallments: 3,
    });
    expect(sent.amount.toFixed(2)).toBe('200.00');

    // Pedir de novo reaproveita a cobrança pendente.
    const again = await payments.startCharge(owner.company.id, placed.id);
    expect(again.id).toBe(charge.id);

    // Ainda pendente no provedor: nada muda.
    await payments.sync(owner.company.id, charge.id);
    expect((await order(owner, placed.id)).status).toBe('awaiting_payment');

    // Aprovado no crédito à vista, sem a tarifa: usa a tabela (D27).
    fake.approve(sent.externalId, {
      amount: '200.00',
      method: 'credit_card',
      installments: 1,
    });
    const approved = await payments.sync(owner.company.id, charge.id);
    expect(approved).toMatchObject({
      status: 'approved',
      method: 'credit_card',
      installments: 1,
      feeEstimated: true,
      divergence: null,
    });
    expect(approved.feeAmount!.toFixed(2)).toBe('8.40');
    expect(approved.netAmount!.toFixed(2)).toBe('191.60');
    const paid = await order(owner, placed.id);
    expect(paid.status).toBe('paid');
    expect(paid.expiresAt).toBeNull();
    // O dinheiro está na conta "a liquidar", não no banco.
    expect(await balance(owner, ctx.toSettleId)).toBe(191.6);
    expect(await balance(owner, ctx.bankId)).toBe(0);
    const credits = await movements(owner, placed.saleId);
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({
      type: 'credit',
      financialAccountId: ctx.toSettleId,
      reference: `fake:${sent.externalId}`,
    });
    expect(credits[0].feeAmount.toFixed(2)).toBe('8.40');

    // Consulta repetida: nenhum efeito novo.
    await payments.sync(owner.company.id, charge.id);
    expect(await movements(owner, placed.saleId)).toHaveLength(1);
    expect(await paidTransitions(owner, placed.id)).toBe(1);

    // Liquidação: transferência do líquido, uma vez só, sem receita.
    const settledAt = new Date();
    fake.settle(sent.externalId, settledAt);
    const settled = await payments.sync(owner.company.id, charge.id);
    expect(settled.settledAt?.toISOString()).toBe(settledAt.toISOString());
    expect(settled.settlementTransferId).not.toBeNull();
    await payments.sync(owner.company.id, charge.id);
    expect(await balance(owner, ctx.toSettleId)).toBe(0);
    expect(await balance(owner, ctx.bankId)).toBe(191.6);
    const transfers = await prisma.withTenant(owner.company.id, () =>
      prisma.transfer.findMany({ where: { companyId: owner.company.id } }),
    );
    expect(transfers).toHaveLength(1);
    expect(transfers[0].amount.toFixed(2)).toBe('191.60');

    // Depois de pago, não há nova cobrança.
    await expect(
      payments.startCharge(owner.company.id, placed.id),
    ).rejects.toMatchObject({ code: 'INVALID_ORDER_TRANSITION' });
  });

  it('tarifa real do provedor prevalece sobre a tabela', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const placed = await newOrder(owner, ctx.key, ctx.variantId);
    const charge = await payments.startCharge(owner.company.id, placed.id);
    fake.approve(fake.lastCharge()!.externalId, {
      amount: '200.00',
      method: 'pix',
      fee: '1.98',
    });
    const approved = await payments.sync(owner.company.id, charge.id);
    expect(approved.feeEstimated).toBe(false);
    expect(approved.feeAmount!.toFixed(2)).toBe('1.98');
    expect(await balance(owner, ctx.toSettleId)).toBe(198.02);
  });

  it('divergências: valor diferente, pedido já pago e pedido vencido não confirmam', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);

    // Valor menor que o pedido.
    const first = await newOrder(owner, ctx.key, ctx.variantId);
    const c1 = await payments.startCharge(owner.company.id, first.id);
    fake.approve(fake.lastCharge()!.externalId, { amount: '150.00' });
    const p1 = await payments.sync(owner.company.id, c1.id);
    expect(p1).toMatchObject({
      status: 'approved',
      divergence: 'amount_mismatch',
      advanceMovementId: null,
    });
    expect((await order(owner, first.id)).status).toBe('awaiting_payment');
    expect(await movements(owner, first.saleId)).toHaveLength(0);
    // Divergente não liquida: o dinheiro não entrou na conta "a liquidar".
    fake.settle(fake.lastCharge()!.externalId);
    const s1 = await payments.sync(owner.company.id, c1.id);
    expect(s1.settlementTransferId).toBeNull();
    expect(await balance(owner, ctx.toSettleId)).toBe(0);

    // A equipe registrou o Pix à mão (D17) antes de o provedor aprovar.
    const second = await newOrder(owner, ctx.key, ctx.variantId);
    const c2 = await payments.startCharge(owner.company.id, second.id);
    await http()
      .post(`/api/v1/orders/${second.id}/payments`)
      .set(auth(owner.accessToken))
      .send({ paymentMethodId: ctx.methodId, amount: '200.00' })
      .expect(201);
    fake.approve(fake.lastCharge()!.externalId, { amount: '200.00' });
    const p2 = await payments.sync(owner.company.id, c2.id);
    expect(p2.divergence).toBe('order_not_payable');
    expect(await movements(owner, second.saleId)).toHaveLength(1);
    expect(await paidTransitions(owner, second.id)).toBe(1);

    // Pago depois do prazo da reserva.
    const third = await newOrder(owner, ctx.key, ctx.variantId);
    const c3 = await payments.startCharge(owner.company.id, third.id);
    await prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrder.update({
        where: { id: third.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      }),
    );
    fake.approve(fake.lastCharge()!.externalId, { amount: '200.00' });
    const p3 = await payments.sync(owner.company.id, c3.id);
    expect(p3.divergence).toBe('order_expired');
    expect(await movements(owner, third.saleId)).toHaveLength(0);
    // Vencido, não aceita nova cobrança.
    await expect(
      payments.startCharge(owner.company.id, third.id),
    ).rejects.toMatchObject({ code: 'ORDER_EXPIRED' });

    const audits = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.count({
        where: {
          companyId: owner.company.id,
          action: 'external_payment.divergence',
        },
      }),
    );
    expect(audits).toBe(3);
  });

  it('recusa leva a payment_failed sem dinheiro, e o cliente pode tentar de novo', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const placed = await newOrder(owner, ctx.key, ctx.variantId);
    const c1 = await payments.startCharge(owner.company.id, placed.id);
    fake.refuse(fake.lastCharge()!.externalId);
    const refused = await payments.sync(owner.company.id, c1.id);
    expect(refused.status).toBe('refused');
    expect((await order(owner, placed.id)).status).toBe('payment_failed');
    expect(await movements(owner, placed.saleId)).toHaveLength(0);
    expect(await balance(owner, ctx.toSettleId)).toBe(0);

    const c2 = await payments.startCharge(owner.company.id, placed.id);
    expect(c2.id).not.toBe(c1.id);
    fake.approve(fake.lastCharge()!.externalId, { amount: '200.00' });
    await payments.sync(owner.company.id, c2.id);
    expect((await order(owner, placed.id)).status).toBe('paid');
  });

  it('provedor fora do ar ou não configurado: erro claro e nada pendente', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner, false);
    const placed = await newOrder(owner, ctx.key, ctx.variantId);
    await expect(
      payments.startCharge(owner.company.id, placed.id),
    ).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_NOT_CONFIGURED' });

    // Configuração inválida é recusada.
    await expect(
      payments.configure(owner.company.id, {
        provider: 'fake',
        paymentMethodId: ctx.methodId,
        settlementAccountId: ctx.toSettleId,
        feeSchedule: FEES,
        maxInstallments: 3,
      }),
    ).rejects.toMatchObject({ code: 'SETTLEMENT_ACCOUNT_SAME_AS_PROVIDER' });
    await expect(
      payments.configure(owner.company.id, {
        provider: 'fake',
        paymentMethodId: ctx.methodId,
        settlementAccountId: ctx.bankId,
        feeSchedule: { pix: { rate: 0 }, credit_card: {} },
        maxInstallments: 3,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FEE_SCHEDULE' });

    await payments.configure(owner.company.id, {
      provider: 'fake',
      paymentMethodId: ctx.methodId,
      settlementAccountId: ctx.bankId,
      feeSchedule: FEES,
      maxInstallments: 3,
    });
    fake.failNextCreate = new Error('timeout');
    await expect(
      payments.startCharge(owner.company.id, placed.id),
    ).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
    const rows = await payments.listForOrder(owner.company.id, placed.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'refused', lastError: 'timeout' });
    // A próxima tentativa funciona.
    const charge = await payments.startCharge(owner.company.id, placed.id);
    expect(charge.checkoutUrl).toMatch(/^https:\/\//);
  });

  it('isolamento entre empresas: cobrança, consulta, configuração e RLS', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const ctxA = await setup(a);
    const ctxB = await setup(b);
    const placed = await newOrder(a, ctxA.key, ctxA.variantId);
    const charge = await payments.startCharge(a.company.id, placed.id);

    await expect(
      payments.startCharge(b.company.id, placed.id),
    ).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
    await expect(payments.sync(b.company.id, charge.id)).rejects.toMatchObject({
      code: 'PAYMENT_NOT_FOUND',
    });
    expect(await payments.listForOrder(b.company.id, placed.id)).toHaveLength(
      0,
    );
    expect(
      await payments.findByExternalId(
        b.company.id,
        'fake',
        fake.lastCharge()!.externalId,
      ),
    ).toBeNull();
    // Forma de pagamento de outra empresa não serve.
    await expect(
      payments.configure(b.company.id, {
        provider: 'fake',
        paymentMethodId: ctxA.methodId,
        settlementAccountId: ctxB.bankId,
        feeSchedule: FEES,
        maxInstallments: 1,
      }),
    ).rejects.toMatchObject({ code: 'PAYMENT_METHOD_WITHOUT_ACCOUNT' });

    // RLS: na transação da empresa B, as linhas de A não aparecem.
    const seen = await prisma.withTenant(b.company.id, async () => ({
      payments: await prisma.externalPayment.count(),
      accounts: await prisma.paymentProviderAccount.count(),
    }));
    expect(seen).toEqual({ payments: 0, accounts: 1 });
  });
});
