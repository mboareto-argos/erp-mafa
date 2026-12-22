/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import { ExternalPaymentsService } from '../../src/modules/payments/gateway/external-payments.service';
import { InfinitePayProvider } from '../../src/modules/payments/gateway/infinitepay-provider';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { getAccountBalance } from './utils/finance-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

type Session = Awaited<ReturnType<typeof registerCompany>>;

// Tabela da conta da MAFA (ADR-0024): a loja paga a taxa até 6x.
const FEES = {
  pix: { rate: 0 },
  credit_card: {
    '1': { rate: 4.2 },
    '2': { rate: 6.09 },
    '3': { rate: 7.01 },
    '4': { rate: 7.91 },
    '5': { rate: 8.8 },
    '6': { rate: 9.67 },
  },
};
const API_KEY = 'inchk_chave_so_de_teste';

type Received = { path: string; key?: string; body: Record<string, any> };

// Fase 4, PR-C (ADR-0024): adaptador da InfinitePay contra um servidor local
// que responde como a documentação do Checkout. O contrato real só se prova
// com pagamento de verdade (PR-E).
describe('InfinitePay: cobrança, avisos e liquidação (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let payments: ExternalPaymentsService;
  let server: Server;
  let received: Received[] = [];
  let linkReply: { status: number; body: unknown };
  let checkReply: { status: number; body: unknown };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const previousUrl = process.env.API_PUBLIC_URL;
  let counter = 0;

  beforeAll(async () => {
    process.env.API_PUBLIC_URL = 'https://erp.example.test/';
    app = await createTestApp();
    prisma = app.get(PrismaService);
    payments = app.get(ExternalPaymentsService);
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      req.on('end', () => {
        received.push({
          path: req.url!,
          key: req.headers['x-api-key'] as string | undefined,
          body: JSON.parse(raw),
        });
        const reply = req.url === '/links' ? linkReply : checkReply;
        res.writeHead(reply.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    app.get(InfinitePayProvider).baseUrl =
      `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    received = [];
    linkReply = {
      status: 200,
      body: { url: 'https://checkout.example.test/mafa/abc' },
    };
    checkReply = { status: 200, body: { success: true, paid: false } };
  });

  afterAll(async () => {
    if (previousUrl === undefined) delete process.env.API_PUBLIC_URL;
    else process.env.API_PUBLIC_URL = previousUrl;
    await app.close();
    await new Promise((done) => server.close(done));
  });

  // Perfume a R$ 200,00 publicado no site, Santo André atendida, credencial
  // do canal, conta "a liquidar" ligada à forma do provedor e conta do banco.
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
    const account = await payments.configure(owner.company.id, {
      provider: 'infinitepay',
      handle: '$mafa-teste',
      apiKey: API_KEY,
      paymentMethodId: method.id,
      settlementAccountId: bank.body.id,
      feeSchedule: FEES,
      maxInstallments: 6,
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
      account,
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

  /** Pedido com link criado; devolve o endereço do aviso, como a InfinitePay. */
  async function charged(
    owner: Session,
    ctx: { key: string; variantId: string },
  ) {
    const placed = await newOrder(owner, ctx.key, ctx.variantId);
    const charge = await payments.startCharge(
      owner.company.id,
      placed.id,
      new Date(),
      'https://site.example.test/pedido',
    );
    const link = received.filter((r) => r.path === '/links').pop()!;
    return {
      placed,
      charge,
      link,
      nsu: link.body.order_nsu as string,
      hook: new URL(link.body.webhook.url as string).pathname,
    };
  }

  const notice = (nsu: string, extra: Record<string, unknown> = {}) => ({
    invoice_slug: 'fatura-1',
    transaction_nsu: 'transacao-1',
    order_nsu: nsu,
    amount: 20000,
    paid_amount: 20000,
    installments: 1,
    capture_method: 'pix',
    ...extra,
  });

  const paidCheck = (
    method: 'pix' | 'credit_card',
    installments = 1,
    paid = 20000,
    amount = 20000,
  ) => ({
    status: 200,
    body: {
      success: true,
      paid: true,
      amount,
      paid_amount: paid,
      installments,
      capture_method: method,
    },
  });

  const one = async (owner: Session, orderId: string) =>
    (await payments.listForOrder(owner.company.id, orderId))[0];

  const transfers = (owner: Session) =>
    prisma.withTenant(owner.company.id, () =>
      prisma.transfer.count({ where: { companyId: owner.company.id } }),
    );

  it('cria o link com valor em centavos, 6x, uso único e vencimento da reserva', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, charge, link } = await charged(owner, ctx);
    expect(charge.checkoutUrl).toBe('https://checkout.example.test/mafa/abc');
    expect(link.key).toBe(API_KEY);
    expect(link.body).toMatchObject({
      handle: 'mafa-teste',
      items: [{ quantity: 1, price: 20000 }],
      redirect_url: 'https://site.example.test/pedido',
      webhook: { events: ['paid', 'settled', 'refunded'] },
      options: { assured_installments: 6, single_payment: true },
    });
    expect(link.body.order_nsu).toBe(
      `${placed.number}-${charge.id.slice(0, 8)}`,
    );
    const until = link.body.options.valid_until as string;
    expect(until).toMatch(/-03:00$/);
    expect(new Date(until).getTime()).toBe(
      Math.floor(placed.expiresAt!.getTime() / 1000) * 1000,
    );
    expect(link.body.webhook.url).toMatch(
      new RegExp(
        `^https://erp.example.test/api/v1/payment-notifications/infinitepay/${owner.company.id}/[\\w-]{43}$`,
      ),
    );
    // Nenhum dado do cliente vai para o provedor.
    expect(JSON.stringify(link.body)).not.toContain('ana.souza');
  });

  it('Pix: confirma só pela consulta, liquida na hora e ignora o aviso repetido', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, charge, nsu, hook } = await charged(owner, ctx);

    // Antes de um aviso, não há o que consultar.
    await payments.sync(owner.company.id, charge.id);
    expect(received.filter((r) => r.path === '/payment_check')).toHaveLength(0);

    // Aviso que a consulta não confirma: sem efeito, e o provedor reenvia.
    await http().post(hook).send(notice(nsu)).expect(503);
    expect((await order(owner, placed.id)).status).toBe('awaiting_payment');
    expect((await one(owner, placed.id)).providerData).not.toHaveProperty(
      'slug',
    );

    // O mesmo aviso, reenviado, agora confirmado.
    checkReply = paidCheck('pix');
    await http().post(hook).send(notice(nsu)).expect(200, { received: true });
    expect(received[received.length - 1].body).toMatchObject({
      handle: 'mafa-teste',
      order_nsu: nsu,
      slug: 'fatura-1',
      transaction_nsu: 'transacao-1',
    });
    expect((await order(owner, placed.id)).status).toBe('paid');
    const payment = await one(owner, placed.id);
    expect(payment).toMatchObject({ status: 'approved', divergence: null });
    expect(payment.feeAmount!.toFixed(2)).toBe('0.00');
    expect(payment.settlementTransferId).not.toBeNull();
    expect(await balance(owner, ctx.toSettleId)).toBe(0);
    expect(await balance(owner, ctx.bankId)).toBe(200);

    const checks = received.length;
    await http().post(hook).send(notice(nsu)).expect(200);
    await http()
      .post(hook)
      .send(notice(nsu, { event: 'settled' }))
      .expect(200);
    expect(received).toHaveLength(checks);
    expect(await movements(owner, placed.saleId)).toHaveLength(1);
    expect(await paidTransitions(owner, placed.id)).toBe(1);
    expect(await transfers(owner)).toBe(1);
  });

  it('cartão em 6x: tarifa da tabela, e a liquidação vem do aviso, uma vez só', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, nsu, hook } = await charged(owner, ctx);

    // Liquidação de cobrança que a consulta não confirma: nada.
    await http()
      .post(hook)
      .send(notice(nsu, { event: 'settled' }))
      .expect(503);
    expect(await transfers(owner)).toBe(0);

    checkReply = paidCheck('credit_card', 6);
    await http()
      .post(hook)
      .send(notice(nsu, { event: 'paid' }))
      .expect(200);
    const paid = await one(owner, placed.id);
    expect(paid).toMatchObject({ installments: 6, feeEstimated: true });
    expect(paid.feeAmount!.toFixed(2)).toBe('19.34');
    expect(paid.settledAt).toBeNull();
    expect(await balance(owner, ctx.toSettleId)).toBe(180.66);

    // Sem tipo, o aviso não liquida.
    await http()
      .post(hook)
      .send(notice(nsu, { outro: 1 }))
      .expect(200);
    expect(await transfers(owner)).toBe(0);

    await Promise.all(
      ['settled', 'payment.settled'].map((event) =>
        http().post(hook).send(notice(nsu, { event })).expect(200),
      ),
    );
    expect(await transfers(owner)).toBe(1);
    expect(await balance(owner, ctx.toSettleId)).toBe(0);
    expect(await balance(owner, ctx.bankId)).toBe(180.66);
  });

  it('7x ou mais: o cliente paga a taxa e o pedido é confirmado sem divergência', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, nsu, hook } = await charged(owner, ctx);
    checkReply = paidCheck('credit_card', 7, 22880);
    await http().post(hook).send(notice(nsu)).expect(200);
    expect((await order(owner, placed.id)).status).toBe('paid');
    const payment = await one(owner, placed.id);
    expect(payment.divergence).toBeNull();
    expect(payment.paidAmount!.toFixed(2)).toBe('228.80');
    expect(payment.feeAmount!.toFixed(2)).toBe('0.00');
    expect(payment.netAmount!.toFixed(2)).toBe('200.00');
    const [credit] = await movements(owner, placed.saleId);
    expect(credit.amount.toFixed(2)).toBe('200.00');
  });

  it('valor cobrado diferente ou pago a menor vira divergência', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    for (const reply of [
      paidCheck('pix', 1, 15000, 15000),
      paidCheck('pix', 1, 19000, 20000),
    ]) {
      const { placed, nsu, hook } = await charged(owner, ctx);
      checkReply = reply;
      await http().post(hook).send(notice(nsu)).expect(200);
      expect((await order(owner, placed.id)).status).toBe('awaiting_payment');
      expect((await one(owner, placed.id)).divergence).toBe('amount_mismatch');
      expect(await movements(owner, placed.saleId)).toHaveLength(0);
    }
    expect(await transfers(owner)).toBe(0);
  });

  it('estorno avisado fica para conferência e não move dinheiro', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, nsu, hook } = await charged(owner, ctx);
    checkReply = paidCheck('pix');
    await http().post(hook).send(notice(nsu)).expect(200);
    expect((await one(owner, placed.id)).refundReview).toBe('none');
    await http()
      .post(hook)
      .send(notice(nsu, { event: 'refunded' }))
      .expect(200);
    const payment = await one(owner, placed.id);
    expect(payment.refundReview).toBe('missing_in_erp');
    expect(payment.refundNotifiedAt).not.toBeNull();
    expect((await order(owner, placed.id)).status).toBe('paid');
    expect(await balance(owner, ctx.bankId)).toBe(200);
  });

  it('token errado, corpo inválido e cobrança desconhecida não têm efeito', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, nsu, hook } = await charged(owner, ctx);
    checkReply = paidCheck('pix');
    const base = hook.slice(0, hook.lastIndexOf('/'));
    await http().post(`${base}/errado`).send(notice(nsu)).expect(401);
    await http()
      .post(hook.replace(owner.company.id, 'nao-e-uuid'))
      .send(notice(nsu))
      .expect(401);
    await http().post(hook).send({ order_nsu: nsu }).expect(400);
    await http().post(hook).send(notice('999999-abcdef12')).expect(200);
    expect(received.filter((r) => r.path === '/payment_check')).toHaveLength(0);
    expect((await order(owner, placed.id)).status).toBe('awaiting_payment');
  });

  it('segredos não aparecem na configuração, na auditoria, na inbox nem nos erros', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    expect(ctx.account).toMatchObject({ hasApiKey: true });
    expect(ctx.account).not.toHaveProperty('apiKey');
    expect(ctx.account).not.toHaveProperty('webhookToken');

    const placed = await newOrder(owner, ctx.key, ctx.variantId);
    linkReply = {
      status: 403,
      body: { error: 'external_checkout_not_enabled', eco: API_KEY },
    };
    await expect(
      payments.startCharge(owner.company.id, placed.id),
    ).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
    expect((await one(owner, placed.id)).lastError).toBe(
      'A InfinitePay respondeu 403 (external_checkout_not_enabled).',
    );
    linkReply = { status: 200, body: { data: 'sem link' } };
    await expect(
      payments.startCharge(owner.company.id, placed.id),
    ).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_UNAVAILABLE' });

    linkReply = {
      status: 200,
      body: { url: 'https://checkout.example.test/x' },
    };
    const { nsu, hook } = await charged(owner, ctx);
    checkReply = paidCheck('pix');
    await http()
      .post(hook)
      .send(notice(nsu, { receipt_url: 'https://recibo.example.test/1' }))
      .expect(200);
    const token = hook.slice(hook.lastIndexOf('/') + 1);
    const stored = await prisma.withTenant(owner.company.id, async () => ({
      audit: await prisma.auditLog.findMany({
        where: { companyId: owner.company.id },
      }),
      inbox: await prisma.paymentNotification.findMany(),
      payments: await prisma.externalPayment.findMany(),
    }));
    const text = JSON.stringify(stored);
    // Nem no log por requisição, mesmo numa chamada com o método errado.
    process.env.LOG_REQUESTS = 'true';
    const written: string[] = [];
    const spy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation((chunk: string | Uint8Array) => {
        written.push(String(chunk));
        return true;
      });
    try {
      await http().get(hook);
      await http().post(hook).send(notice(nsu));
      await new Promise((done) => setTimeout(done, 20));
    } finally {
      spy.mockRestore();
      delete process.env.LOG_REQUESTS;
    }
    expect(written.join('')).toContain('payment-notifications');
    expect(written.join('')).not.toContain(token);

    expect(text).not.toContain(API_KEY);
    expect(text).not.toContain(token);
    expect(text).not.toContain('recibo.example.test');
    expect(stored.inbox[0].fields).toContain('receipt_url');
  });

  it('isolamento entre empresas: token e aviso de uma não servem para a outra', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const ctxA = await setup(a);
    const ctxB = await setup(b);
    const chargeA = await charged(a, ctxA);
    const chargeB = await charged(b, ctxB);
    checkReply = paidCheck('pix');

    // Empresa A com o token de B.
    const tokenB = chargeB.hook.slice(chargeB.hook.lastIndexOf('/') + 1);
    const forged = chargeA.hook.replace(/[^/]+$/, tokenB);
    await http().post(forged).send(notice(chargeA.nsu)).expect(401);
    // Endereço de B com a cobrança de A: não encontra.
    await http().post(chargeB.hook).send(notice(chargeA.nsu)).expect(200);
    expect((await order(a, chargeA.placed.id)).status).toBe('awaiting_payment');
    expect((await order(b, chargeB.placed.id)).status).toBe('awaiting_payment');

    const seen = await prisma.withTenant(a.company.id, () =>
      prisma.paymentNotification.count(),
    );
    expect(seen).toBe(0);
  });
});
