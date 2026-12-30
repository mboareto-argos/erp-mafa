/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication, Logger } from '@nestjs/common';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import { ExternalPaymentsService } from '../../src/modules/payments/gateway/external-payments.service';
import { InfinitePayProvider } from '../../src/modules/payments/gateway/infinitepay-provider';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { switchRole } from './utils/role-helpers';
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
  /** Resposta só para link com os dados do cliente. */
  let contactReply: { status: number; body: unknown } | null = null;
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
        const body = JSON.parse(raw);
        received.push({
          path: req.url!,
          key: req.headers['x-api-key'] as string | undefined,
          body,
        });
        const reply =
          req.url !== '/links'
            ? checkReply
            : ((body.customer && contactReply) ?? linkReply);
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
    contactReply = null;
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
      options: {
        assured_installments: 6,
        single_payment: true,
        require_delivery_address: false,
      },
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
    // Só o contato vai para o provedor: nem endereço nem CPF (ADR-0028).
    expect(link.body.customer).toEqual({
      name: 'Ana Souza',
      email: 'ana.souza@example.com',
      phone_number: '+5511988887777',
    });
    expect(link.body).not.toHaveProperty('address');
    expect(JSON.stringify(link.body)).not.toMatch(/Figueiras|09010/);
  });

  it('dados do cliente recusados: o link sai sem eles, e nada pessoal vai para o log', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    try {
      for (const status of [400, 422]) {
        received = [];
        contactReply = {
          status,
          body: { error: 'invalid_customer', message: 'ana.souza@example.com' },
        };
        const { charge } = await charged(owner, ctx);
        expect(charge.checkoutUrl).toBe(
          'https://checkout.example.test/mafa/abc',
        );
        const links = received.filter((r) => r.path === '/links');
        expect(links).toHaveLength(2);
        expect(links[1].body).not.toHaveProperty('customer');
        expect(links[1].body.order_nsu).toBe(links[0].body.order_nsu);
      }
      expect(warn).toHaveBeenCalledTimes(2);

      // Erro que não é dos dados enviados: sem segunda tentativa.
      received = [];
      contactReply = { status: 500, body: { message: 'Ana Souza' } };
      const placed = await newOrder(owner, ctx.key, ctx.variantId);
      await expect(
        payments.startCharge(owner.company.id, placed.id),
      ).rejects.toMatchObject({ code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
      expect(received).toHaveLength(1);
      const text = JSON.stringify([
        warn.mock.calls,
        error.mock.calls,
        (await one(owner, placed.id)).lastError,
      ]);
      expect(text).not.toMatch(/ana.souza|Ana Souza|98888/i);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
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
    // Fica gravado com os nomes dos campos, sem os valores (PR-E).
    for (let i = 0; i < 2; i += 1)
      await http()
        .post(hook)
        .send({ order_nsu: nsu, event_type: 'refunded' })
        .expect(400);
    const rejected = await prisma.withTenant(owner.company.id, () =>
      prisma.paymentNotification.findMany({
        where: {
          companyId: owner.company.id,
          lastError: 'Formato não reconhecido.',
        },
      }),
    );
    expect(rejected).toMatchObject([
      {
        status: 'failed',
        attempts: 2,
        fields: ['order_nsu', 'event_type'],
        externalPaymentId: null,
      },
    ]);
    expect(JSON.stringify(rejected)).not.toContain(nsu);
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
      'A InfinitePay respondeu 403 (external_checkout_not_enabled). Ligue "Habilitar checkout integrado" nas Configurações do Checkout e confira a InfiniteTag.',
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

  // ------------------------------------------------ PR-D: equipe e canal

  const api = '/api/v1/payment-gateway';
  const RATES = [4.2, 6.09, 7.01, 7.91, 8.8, 9.67];

  it('configuração pela equipe: cria a conta a liquidar, mantém a chave e só o proprietário acessa', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const bank = await http()
      .post('/api/v1/financial-accounts')
      .set(auth(token))
      .send({ name: 'InfinitePay' })
      .expect(201);
    const empty = await http()
      .get(`${api}/infinitepay`)
      .set(auth(token))
      .expect(200);
    expect(empty.body).toEqual({ ready: true, account: null });

    const body = {
      handle: '$mafa-teste',
      settlementAccountId: bank.body.id,
      installmentRates: RATES,
      active: true,
    };
    // Sem chave na primeira vez, nada é criado.
    await http()
      .put(`${api}/infinitepay`)
      .set(auth(token))
      .send(body)
      .expect(400);
    const saved = await http()
      .put(`${api}/infinitepay`)
      .set(auth(token))
      .send({ ...body, apiKey: API_KEY })
      .expect(200);
    expect(saved.body.account).toMatchObject({
      handle: 'mafa-teste',
      hasApiKey: true,
      maxInstallments: 6,
      toSettleAccountName: 'InfinitePay a liquidar',
    });
    expect(JSON.stringify(saved.body)).not.toContain(API_KEY);
    expect(saved.body.account).not.toHaveProperty('webhookToken');

    // Salvar de novo sem a chave mantém a chave, o token, a forma e a conta.
    const row = () =>
      prisma.withTenant(owner.company.id, () =>
        prisma.paymentProviderAccount.findFirstOrThrow(),
      );
    const before = await row();
    await http()
      .put(`${api}/infinitepay`)
      .set(auth(token))
      .send({ ...body, active: false })
      .expect(200);
    expect(await row()).toMatchObject({
      apiKey: API_KEY,
      webhookToken: before.webhookToken,
      paymentMethodId: before.paymentMethodId,
      active: false,
    });
    const accounts = await http()
      .get('/api/v1/financial-accounts')
      .set(auth(token))
      .expect(200);
    expect(
      accounts.body.filter(
        (a: { name: string }) => a.name === 'InfinitePay a liquidar',
      ),
    ).toHaveLength(1);

    const admin = await switchRole(app, owner, 'admin');
    await http().get(`${api}/infinitepay`).set(auth(admin)).expect(403);
    await http()
      .put(`${api}/infinitepay`)
      .set(auth(admin))
      .send(body)
      .expect(403);
  });

  it('canal: pede a cobrança, confirma na volta do cliente e só vê os próprios pedidos', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const placed = await newOrder(owner, ctx.key, ctx.variantId);
    const base = `/api/v1/storefront/orders/${placed.number}/payment`;
    const returnUrl = 'https://site.example.test/pedido';

    await http()
      .post(base)
      .set(auth(ctx.key))
      .send({ returnUrl: 'http://site.example.test' })
      .expect(400);
    const charge = await http()
      .post(base)
      .set(auth(ctx.key))
      .send({ returnUrl })
      .expect(200);
    expect(charge.body).toEqual({
      checkoutUrl: 'https://checkout.example.test/mafa/abc',
      amount: '200.00',
      expiresAt: placed.expiresAt!.toISOString(),
    });
    await http().post(base).set(auth(ctx.key)).send({ returnUrl }).expect(200);
    expect(received.filter((r) => r.path === '/links')).toHaveLength(1);

    const refs = {
      orderNsu: received[0].body.order_nsu as string,
      slug: 'fatura-1',
      transactionNsu: 'transacao-1',
    };
    const check = (key: string, body: object = refs) =>
      http().post(`${base}/check`).set(auth(key)).send(body);

    // Outra credencial da mesma empresa e outra empresa não alcançam o pedido.
    const other = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(owner.accessToken))
      .send({ name: 'Outro canal', scopes: ['orders:read', 'orders:write'] })
      .expect(201);
    const stranger = await setup(await registerCompany(app));
    checkReply = paidCheck('pix');
    for (const key of [other.body.credential as string, stranger.key]) {
      await check(key).expect(404);
      await http().post(base).set(auth(key)).send({ returnUrl }).expect(404);
    }
    await check(ctx.key, { ...refs, orderNsu: '1-deadbeef' }).expect(404);

    checkReply = { status: 500, body: {} };
    expect((await check(ctx.key).expect(200)).body).toEqual({
      payment: 'pending',
      orderStatus: 'awaiting_payment',
    });
    checkReply = { status: 200, body: { success: true, paid: false } };
    expect((await check(ctx.key).expect(200)).body.payment).toBe('pending');
    checkReply = paidCheck('pix');
    for (let i = 0; i < 2; i += 1)
      expect((await check(ctx.key).expect(200)).body).toEqual({
        payment: 'confirmed',
        orderStatus: 'paid',
      });
    expect(await transfers(owner)).toBe(1);

    // Credencial sem orders:write não cobra.
    const reader = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(owner.accessToken))
      .send({ name: 'Leitura', scopes: ['orders:read'] })
      .expect(201);
    await check(reader.body.credential as string).expect(403);
  });

  it('liquidação à mão: aparece a receber, baixa uma vez só e respeita a permissão', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const { placed, nsu, hook } = await charged(owner, ctx);
    checkReply = paidCheck('credit_card', 6);
    await http().post(hook).send(notice(nsu)).expect(200);

    const pending = await http()
      .get(`${api}/to-settle`)
      .set(auth(owner.accessToken))
      .expect(200);
    expect(pending.body.total).toBe('180.66');
    expect(pending.body.items).toHaveLength(1);
    expect(pending.body.items[0].orderNumber).toBe(placed.number);
    const id = pending.body.items[0].id as string;

    // Outra empresa não vê nem baixa.
    const stranger = await registerCompany(app);
    await http()
      .post(`${api}/payments/${id}/settle`)
      .set(auth(stranger.accessToken))
      .expect(404);
    expect(
      (
        await http()
          .get(`${api}/orders/${placed.id}`)
          .set(auth(stranger.accessToken))
          .expect(200)
      ).body,
    ).toEqual([]);

    const token = owner.accessToken;
    await Promise.all(
      [1, 2].map(() =>
        http()
          .post(`${api}/payments/${id}/settle`)
          .set(auth(token))
          .expect(200),
      ),
    );
    // O aviso atrasado não baixa de novo.
    await http()
      .post(hook)
      .send(notice(nsu, { event: 'settled' }))
      .expect(200);
    expect(await transfers(owner)).toBe(1);
    expect(await balance(owner, ctx.toSettleId)).toBe(0);
    expect(await balance(owner, ctx.bankId)).toBe(180.66);
    const list = await http()
      .get(`${api}/orders/${placed.id}`)
      .set(auth(token))
      .expect(200);
    expect(list.body[0]).toMatchObject({
      awaitingSettlement: false,
      feeEstimated: true,
    });
    expect(list.body[0]).not.toHaveProperty('providerData');
    expect(list.body[0]).not.toHaveProperty('checkoutUrl');

    const seller = await switchRole(app, owner, 'sales');
    await http()
      .post(`${api}/payments/${id}/settle`)
      .set(auth(seller))
      .expect(403);
    await http().get(`${api}/to-settle`).set(auth(seller)).expect(403);
  });

  it('reembolso sai da conta onde o dinheiro está e a equipe confirma o estorno', async () => {
    const owner = await registerCompany(app);
    const ctx = await setup(owner);
    const token = owner.accessToken;
    const review = async () =>
      (await http().get(`${api}/review`).set(auth(token)).expect(200)).body;
    const confirm = (id: string) =>
      http().post(`${api}/payments/${id}/confirm-refund`).set(auth(token));
    const cancel = (id: string) =>
      http()
        .post(`/api/v1/orders/${id}/cancel`)
        .set(auth(token))
        .send({ reason: 'Cliente desistiu' })
        .expect(201);

    // Pix já liquidado: o reembolso sai do banco (ADR-0014, item 4).
    const pix = await charged(owner, ctx);
    checkReply = paidCheck('pix');
    await http().post(pix.hook).send(notice(pix.nsu)).expect(200);
    expect(await review()).toEqual([]);
    await confirm(pix.charge.id).expect(409);
    await cancel(pix.placed.id);
    expect(await balance(owner, ctx.bankId)).toBe(0);
    expect(await balance(owner, ctx.toSettleId)).toBe(0);
    expect(await review()).toMatchObject([
      { id: pix.charge.id, refundReview: 'missing_in_provider' },
    ]);
    await confirm(pix.charge.id).expect(200);
    expect(await review()).toEqual([]);

    // Cartão ainda a liquidar: sai da conta "a liquidar" e não há o que baixar.
    const card = await charged(owner, ctx);
    checkReply = paidCheck('credit_card', 1);
    await http().post(card.hook).send(notice(card.nsu)).expect(200);
    await cancel(card.placed.id);
    expect(await balance(owner, ctx.bankId)).toBe(0);
    expect(
      (await http().get(`${api}/to-settle`).set(auth(token)).expect(200)).body,
    ).toEqual({ total: '0.00', items: [] });
    await http()
      .post(`${api}/payments/${card.charge.id}/settle`)
      .set(auth(token))
      .expect(409);

    // Divergente: aparece para conferir até a equipe confirmar o estorno.
    const wrong = await charged(owner, ctx);
    checkReply = paidCheck('pix', 1, 15000, 15000);
    await http().post(wrong.hook).send(notice(wrong.nsu)).expect(200);
    expect(await review()).toHaveLength(2);
    await http()
      .post(`${api}/payments/${wrong.charge.id}/settle`)
      .set(auth(token))
      .expect(409);
    await confirm(wrong.charge.id).expect(200);
    expect((await review()).map((r: { id: string }) => r.id)).toEqual([
      card.charge.id,
    ]);
  });
});
