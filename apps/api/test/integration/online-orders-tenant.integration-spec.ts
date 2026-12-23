/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { storefrontOrderSchema } from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../src/prisma/prisma.service';
import { OnlineOrdersService } from '../../src/modules/sales/orders/online-orders.service';
import { isValidCpf } from '../../src/modules/sales/orders/cpf';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { getAccountBalance } from './utils/finance-helpers';
import { switchRole } from './utils/role-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

type Session = Awaited<ReturnType<typeof registerCompany>>;

// Fase 3, PR-F (ADR-0012; ADR-0022, itens 1, 6, 7, 9 e 10; D16, D17): pedido
// online criado, consultado e cancelado pelo canal; pagamento registrado pela
// equipe; preparo, envio e entrega na tela Pedidos.
describe('Pedido online (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let orders: OnlineOrdersService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const MINUTE = 60_000;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    orders = app.get(OnlineOrdersService);
  });

  afterAll(async () => {
    await app.close();
  });

  // Perfume a R$ 200,00 publicado no site (custo R$ 120,00), Santo André
  // atendida, Pix ligado a uma conta e credencial do canal com pedidos.
  async function setup(owner: Session, stock = 2) {
    counter += 1;
    const token = owner.accessToken;
    const product = await createProduct(app, token, {
      name: `Asad ${counter}`,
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
        slug: `asad-${counter}-${Date.now()}`,
        shortDescription: 'Pimenta e tabaco.',
      })
      .expect(200);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/images`)
      .set(auth(token))
      .send({ url: `/uploads/teste/asad-${counter}.jpg`, role: 'frasco' })
      .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${product.id}/channels/site`)
      .set(auth(token))
      .send({ published: true })
      .expect(200);
    if (stock > 0) await receiveStock(app, token, variantId, stock, 120);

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
      .send({ name: `Conta do Pix ${counter}` })
      .expect(201);
    const pix = await createPaymentMethod(app, token, {
      type: 'pix',
      name: `Pix ${counter}`,
      financialAccountId: account.body.id,
    });
    const key = await credential(token);
    return {
      productId: product.id as string,
      variantId,
      accountId: account.body.id as string,
      pixId: pix.id as string,
      key,
    };
  }

  async function credential(token: string) {
    const response = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(token))
      .send({
        name: `Site ${Date.now()}`,
        scopes: ['catalog:read', 'orders:read', 'orders:write'],
      })
      .expect(201);
    return response.body.credential as string;
  }

  const orderBody = (
    variantId: string,
    extra: {
      ref?: string;
      price?: string;
      cep?: string;
      quantity?: number;
    } = {},
  ) => ({
    externalReference: extra.ref ?? `site-${Date.now()}-${Math.random()}`,
    customer: {
      name: 'Ana Souza',
      email: 'Ana.Souza@example.com',
      whatsapp: '(11) 98888-7777',
      cpf: '529.982.247-25',
    },
    shippingAddress: {
      cep: extra.cep ?? '09010-000',
      street: 'Rua das Figueiras',
      number: '120',
      district: 'Jardim',
      city: 'Santo André',
      state: 'sp',
    },
    items: [
      {
        productVariantId: variantId,
        quantity: extra.quantity ?? 1,
        unitPrice: extra.price ?? '200.00',
      },
    ],
  });

  const createOrder = (key: string, body: object, idempotencyKey?: string) => {
    const call = http().post('/api/v1/storefront/orders').set(auth(key));
    if (idempotencyKey) call.set('Idempotency-Key', idempotencyKey);
    return call.send(body);
  };

  const staffOrder = async (token: string, id: string) =>
    (await http().get(`/api/v1/orders/${id}`).set(auth(token)).expect(200))
      .body;

  const orderId = (owner: Session, number: number) =>
    prisma.withTenant(owner.company.id, async () => {
      const order = await prisma.onlineOrder.findFirstOrThrow({
        where: { companyId: owner.company.id, number },
      });
      return order.id;
    });

  const clientIdOf = (owner: Session) =>
    prisma.withTenant(owner.company.id, async () => {
      const client = await prisma.integrationClient.findFirstOrThrow({
        where: { companyId: owner.company.id },
        orderBy: { createdAt: 'desc' },
      });
      return client.id;
    });

  const available = async (token: string, variantId: string) => {
    const balances = await http()
      .get('/api/v1/inventory/balances')
      .set(auth(token))
      .expect(200);
    const row = (
      balances.body as { productVariantId: string; quantityAvailable: string }[]
    ).find((item) => item.productVariantId === variantId);
    return row ? Number(row.quantityAvailable) : 0;
  };

  it('ciclo completo: criação idempotente, número a partir de 1001, pagamento, preparo, envio e entrega', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, accountId, pixId, key } = await setup(owner);
    const body = orderBody(variantId, { ref: 'site-ref-1' });

    // Sem chave de idempotência, o pedido é recusado.
    const noKey = await createOrder(key, body).expect(400);
    expect(noKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const first = await createOrder(key, body, 'pedido-1').expect(201);
    const order = storefrontOrderSchema.parse(first.body);
    expect(order).toMatchObject({
      number: 1001,
      externalReference: 'site-ref-1',
      status: 'awaiting_payment',
      total: '200.00',
      paidAt: null,
      items: [
        {
          productVariantId: variantId,
          quantity: 1,
          unitPrice: '200.00',
          fulfillment: 'reserved',
        },
      ],
      gift: false,
      delivery: {
        city: 'Santo André',
        state: 'SP',
        minBusinessDays: 5,
        maxBusinessDays: 10,
      },
    });
    // A resposta não traz custo, margem nem dados do cliente.
    expect(JSON.stringify(first.body)).not.toMatch(/cost|margin|email|cpf/i);
    const expiresIn = Date.parse(order.expiresAt!) - Date.now();
    expect(expiresIn).toBeGreaterThan(29 * MINUTE);
    expect(expiresIn).toBeLessThanOrEqual(30 * MINUTE);

    // Mesma chave: mesmo pedido. Mesma referência com outra chave: recusa.
    const again = await createOrder(key, body, 'pedido-1').expect(201);
    expect(again.body.number).toBe(1001);
    const dup = await createOrder(key, body, 'pedido-1b').expect(409);
    expect(dup.body.error).toMatchObject({
      code: 'ORDER_ALREADY_EXISTS',
      details: { number: 1001 },
    });
    const second = await createOrder(
      key,
      orderBody(variantId, { ref: 'site-ref-2' }),
      'pedido-2',
    ).expect(201);
    expect(second.body.number).toBe(1002);

    // Cliente achado pelo e-mail: os dois pedidos usam o mesmo cadastro.
    const customers = await prisma.withTenant(owner.company.id, () =>
      prisma.customer.findMany({ where: { companyId: owner.company.id } }),
    );
    expect(customers).toHaveLength(1);
    expect(customers[0]).toMatchObject({
      email: 'ana.souza@example.com',
      whatsapp: '11988887777',
    });

    // O canal consulta pelo número; a equipe vê na lista.
    const fetched = await http()
      .get('/api/v1/storefront/orders/1001')
      .set(auth(key))
      .expect(200);
    expect(fetched.body.status).toBe('awaiting_payment');
    const list = await http()
      .get('/api/v1/orders?status=awaiting_payment')
      .set(auth(token))
      .expect(200);
    expect(
      list.body.items.map((item: { number: number }) => item.number),
    ).toEqual([1002, 1001]);
    expect(list.body.counts).toMatchObject({ awaiting_payment: 2 });

    const id = await orderId(owner, 1001);
    const detail = await staffOrder(token, id);
    expect(detail).toMatchObject({
      customerCpf: '52998224725',
      shippingCep: '09010000',
      shippingState: 'SP',
      sale: { status: 'reserved', total: '200' },
    });

    // A venda do pedido não anda pela tela de Vendas.
    const locked = await http()
      .post(`/api/v1/sales/${detail.sale.id}/confirm`)
      .set(auth(token))
      .send({ payments: [] })
      .expect(409);
    expect(locked.body.error.code).toBe('SITE_SALE_LOCKED');

    // Envio antes do pagamento: transição inválida.
    const early = await http()
      .post(`/api/v1/orders/${id}/status`)
      .set(auth(token))
      .send({ status: 'shipped' })
      .expect(409);
    expect(early.body.error).toMatchObject({
      code: 'INVALID_ORDER_TRANSITION',
      details: { from: 'awaiting_payment', to: 'shipped' },
    });

    // D17: a equipe registra o Pix recebido, no valor total.
    const wrong = await http()
      .post(`/api/v1/orders/${id}/payments`)
      .set(auth(token))
      .send({ paymentMethodId: pixId, amount: '150.00' })
      .expect(400);
    expect(wrong.body.error).toMatchObject({
      code: 'ORDER_PAYMENT_MISMATCH',
      details: { expected: '200' },
    });
    const paid = await http()
      .post(`/api/v1/orders/${id}/payments`)
      .set(auth(token))
      .set('Idempotency-Key', 'pagamento-1001')
      .send({
        paymentMethodId: pixId,
        amount: '200.00',
        feeAmount: '0',
        reference: 'E2E-1001',
      })
      .expect(201);
    expect(paid.body).toMatchObject({
      status: 'paid',
      expiresAt: null,
      advance: { balance: '200' },
    });
    expect(await getAccountBalance(app, token, accountId)).toBe('200');
    // Pago: a reserva deixa de expirar.
    const reservations = await prisma.withTenant(owner.company.id, () =>
      prisma.stockReservation.findMany({
        where: { saleId: detail.sale.id, status: 'active' },
      }),
    );
    expect(reservations.map((item) => item.expiresAt)).toEqual([null]);
    // Pago, o canal não cancela mais.
    const channelCancel = await http()
      .post('/api/v1/storefront/orders/1001/cancel')
      .set(auth(key))
      .send({})
      .expect(409);
    expect(channelCancel.body.error.code).toBe('ORDER_CANCEL_NOT_ALLOWED');

    for (const status of ['preparing', 'shipped', 'delivered'])
      await http()
        .post(`/api/v1/orders/${id}/status`)
        .set(auth(token))
        .send({ status })
        .expect(201);

    const done = await staffOrder(token, id);
    expect(done).toMatchObject({
      status: 'delivered',
      sale: { status: 'confirmed' },
      advance: { balance: '0' },
    });
    expect(done.paidAt && done.preparingAt && done.shippedAt).toBeTruthy();
    expect(
      done.history.map((item: { toStatus: string }) => item.toStatus),
    ).toEqual([
      'awaiting_payment',
      'paid',
      'preparing',
      'shipped',
      'delivered',
    ]);
    expect(done.history[1]).toMatchObject({ actor: 'staff' });
    expect(done.history[1].changedByName).toBeTruthy();
    // Envio confirma a venda sem nova entrada de caixa.
    expect(await getAccountBalance(app, token, accountId)).toBe('200');

    const late = await http()
      .post(`/api/v1/orders/${id}/cancel`)
      .set(auth(token))
      .send({ reason: 'Cliente desistiu' })
      .expect(409);
    expect(late.body.error.code).toBe('ORDER_CANCEL_NOT_ALLOWED');
  });

  it('recusas na criação: CEP fora da área, preço divergente, CPF inválido', async () => {
    const owner = await registerCompany(app);
    const { variantId, key } = await setup(owner);

    const outside = await createOrder(
      key,
      orderBody(variantId, { cep: '01001-000' }),
      'fora',
    ).expect(422);
    expect(outside.body.error.code).toBe('DELIVERY_AREA_NOT_SERVED');

    const price = await createOrder(
      key,
      orderBody(variantId, { price: '180.00' }),
      'preco',
    ).expect(409);
    expect(price.body.error).toMatchObject({
      code: 'PRICE_CHANGED',
      details: { items: [{ productVariantId: variantId, price: '200' }] },
    });

    const badCpf = orderBody(variantId);
    badCpf.customer.cpf = '123.456.789-00';
    const cpf = await createOrder(key, badCpf, 'cpf').expect(400);
    expect(cpf.body.error.code).toBe('INVALID_CPF');
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('11111111111')).toBe(false);

    // Nada foi gravado, e o número continua livre para o primeiro pedido.
    const count = await prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrder.count({ where: { companyId: owner.company.id } }),
    );
    expect(count).toBe(0);
    const ok = await createOrder(key, orderBody(variantId), 'ok').expect(201);
    expect(ok.body.number).toBe(1001);
  });

  it('expiração preguiçosa e cancelamento pelo canal liberam a reserva', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const companyId = owner.company.id;
    const { variantId, pixId, key } = await setup(owner);

    await createOrder(key, orderBody(variantId), 'a').expect(201);
    await createOrder(key, orderBody(variantId), 'b').expect(201);
    expect(await available(token, variantId)).toBe(0);

    // 1002 cancelado pelo cliente: a unidade volta.
    const cancelled = await http()
      .post('/api/v1/storefront/orders/1002/cancel')
      .set(auth(key))
      .send({ reason: 'Desisti' })
      .expect(200);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      expiresAt: null,
    });
    expect(cancelled.body.cancelledAt).toBeTruthy();
    expect(await available(token, variantId)).toBe(1);

    // 1001 passa do prazo: a leitura seguinte cancela, sem job.
    const clientId = await clientIdOf(owner);
    const later = new Date(Date.now() + 31 * MINUTE);
    const expired = await prisma.withTenant(companyId, () =>
      orders.getForChannel(companyId, clientId, '1001', later),
    );
    expect(expired.status).toBe('cancelled');
    expect(await available(token, variantId)).toBe(2);

    const id = await orderId(owner, 1001);
    const detail = await staffOrder(token, id);
    expect(detail).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Pagamento não confirmado no prazo',
      sale: { status: 'cancelled' },
    });
    expect(detail.history[1]).toMatchObject({
      fromStatus: 'awaiting_payment',
      toStatus: 'cancelled',
      actor: 'system',
    });

    // Pagamento depois do prazo é recusado.
    await createOrder(key, orderBody(variantId), 'c').expect(201);
    const third = await orderId(owner, 1003);
    await expect(
      prisma.withTenant(companyId, () =>
        orders.registerPayment(
          {
            companyId,
            userId: owner.user.id,
            roleName: 'owner',
            permissions: [],
          },
          third,
          { paymentMethodId: pixId, amount: '200' },
          later,
        ),
      ),
    ).rejects.toMatchObject({ code: 'ORDER_EXPIRED' });

    // A lista da equipe também expira o que venceu.
    const list = await prisma.withTenant(companyId, () =>
      orders.list(companyId, { page: 1, pageSize: 20 }, later),
    );
    expect(list.counts).toMatchObject({ cancelled: 3 });
  });

  it('cancelamento pela equipe reembolsa; encomenda não é enviada antes de chegar', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId, accountId, pixId, key } = await setup(
      owner,
      1,
    );

    await createOrder(key, orderBody(variantId), 'pago').expect(201);
    const id = await orderId(owner, 1001);
    await http()
      .post(`/api/v1/orders/${id}/payments`)
      .set(auth(token))
      .send({ paymentMethodId: pixId, amount: '200', feeAmount: '8.40' })
      .expect(201);
    expect(await getAccountBalance(app, token, accountId)).toBe('191.6');

    const missingReason = await http()
      .post(`/api/v1/orders/${id}/cancel`)
      .set(auth(token))
      .send({})
      .expect(400);
    expect(missingReason.body.error.code).toBeDefined();
    const cancelled = await http()
      .post(`/api/v1/orders/${id}/cancel`)
      .set(auth(token))
      .send({ reason: 'Sem condição de entrega', reference: 'PIX-DEV-1' })
      .expect(201);
    expect(cancelled.body).toMatchObject({
      status: 'cancelled',
      sale: { status: 'cancelled' },
      advance: { balance: '0' },
    });
    expect(await getAccountBalance(app, token, accountId)).toBe('-8.4');
    expect(await available(token, variantId)).toBe(1);

    // Sem unidade livre e aceitando encomenda: o item vem por encomenda.
    await http()
      .patch(`/api/v1/catalog/products/${productId}/variants/${variantId}`)
      .set(auth(token))
      .send({ acceptsBackorder: true })
      .expect(200);
    await createOrder(key, orderBody(variantId), 'livre').expect(201);
    const backorder = await createOrder(
      key,
      orderBody(variantId),
      'encomenda',
    ).expect(201);
    expect(backorder.body.items[0].fulfillment).toBe('on_order');
    // Fase 5, PR-B (D19): com encomenda, o prazo vai a 15 dias úteis.
    expect(backorder.body.delivery).toMatchObject({
      minBusinessDays: 5,
      maxBusinessDays: 15,
    });
    const listed = await http()
      .get('/api/v1/storefront/catalog/products')
      .set(auth(key))
      .expect(200);
    expect(listed.body.items[0].variants[0]).toMatchObject({
      availability: 'on_order',
      delivery: { minBusinessDays: 5, maxBusinessDays: 15 },
    });
    const pendingId = await orderId(owner, backorder.body.number);
    await http()
      .post(`/api/v1/orders/${pendingId}/payments`)
      .set(auth(token))
      .send({ paymentMethodId: pixId, amount: '200' })
      .expect(201);
    const blocked = await http()
      .post(`/api/v1/orders/${pendingId}/status`)
      .set(auth(token))
      .send({ status: 'shipped' })
      .expect(409);
    expect(blocked.body.error).toMatchObject({
      code: 'ORDER_ITEMS_PENDING',
      details: { pendingItems: 1 },
    });
    const list = await http()
      .get('/api/v1/orders')
      .set(auth(token))
      .expect(200);
    expect(
      list.body.items.find(
        (item: { number: number }) => item.number === backorder.body.number,
      ),
    ).toMatchObject({ status: 'paid', hasOnOrderItems: true });

    // A mercadoria chega e o item fica reservado: o prazo prometido não muda.
    await receiveStock(app, token, variantId, 1, 120);
    await http()
      .post(
        `/api/v1/orders/${pendingId}/items/${(await staffOrder(token, pendingId)).sale.items[0].id}/reserve`,
      )
      .set(auth(token))
      .send({})
      .expect(201);
    const arrived = await http()
      .get(`/api/v1/storefront/orders/${backorder.body.number}`)
      .set(auth(key))
      .expect(200);
    expect(arrived.body.items[0].fulfillment).toBe('reserved');
    expect(arrived.body.delivery.maxBusinessDays).toBe(15);
  });

  // Fase 5, PR-B (D41): presente sem custo, com mensagem de até 200 caracteres.
  it('presente: a equipe vê a mensagem, o canal só sabe que é presente', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, key } = await setup(owner, 3);
    const message = 'Feliz aniversário, mãe!\nCom carinho, Ana';

    const gift = await createOrder(
      key,
      { ...orderBody(variantId), gift: { message: `  ${message}  ` } },
      'presente',
    ).expect(201);
    expect(gift.body).toMatchObject({ gift: true, total: '200.00' });
    expect(JSON.stringify(gift.body)).not.toContain('aniversário');
    const detail = await staffOrder(token, await orderId(owner, 1001));
    expect(detail).toMatchObject({ isGift: true, giftMessage: message });

    // Sem mensagem, ou só com espaços: presente com cartão em branco.
    await createOrder(
      key,
      { ...orderBody(variantId), gift: { message: '   ' } },
      'sem-mensagem',
    ).expect(201);
    expect(await staffOrder(token, await orderId(owner, 1002))).toMatchObject({
      isGift: true,
      giftMessage: null,
    });

    const long = await createOrder(
      key,
      { ...orderBody(variantId), gift: { message: 'a'.repeat(201) } },
      'longa',
    ).expect(400);
    expect(long.body.error.code).toBe('VALIDATION_ERROR');
    await createOrder(
      key,
      { ...orderBody(variantId), gift: { message: 'a'.repeat(200) } },
      'limite',
    ).expect(201);

    const list = await http()
      .get('/api/v1/orders')
      .set(auth(token))
      .expect(200);
    expect(
      list.body.items.every((item: { isGift: boolean }) => item.isGift),
    ).toBe(true);
    // A mensagem é pessoal: não vai para a auditoria.
    const audit = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.findMany({ where: { companyId: owner.company.id } }),
    );
    expect(JSON.stringify(audit)).not.toContain('aniversário');
  });

  // Fase 5, PR-B (D44; ADR-0025, item 20).
  it('consentimento de ofertas: marcado grava origem site; não marcado não muda nada', async () => {
    const owner = await registerCompany(app);
    const other = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, key } = await setup(owner, 6);
    // Mesmo e-mail em outra empresa: não pode ser tocado.
    await http()
      .post('/api/v1/customers')
      .set(auth(other.accessToken))
      .send({ name: 'Ana Souza', email: 'ana.souza@example.com' })
      .expect(201);
    const customerOf = (session: Session) =>
      prisma.withTenant(session.company.id, () =>
        prisma.customer.findFirstOrThrow({
          where: { companyId: session.company.id },
        }),
      );
    const order = (idempotencyKey: string, marketingConsent?: boolean) =>
      createOrder(
        key,
        { ...orderBody(variantId), marketingConsent },
        idempotencyKey,
      ).expect(201);

    await order('sem-caixa');
    expect((await customerOf(owner)).marketingConsentAt).toBeNull();

    await order('marcado', true);
    const granted = await customerOf(owner);
    expect(granted).toMatchObject({
      marketingConsentSource: 'site',
      marketingOptOutAt: null,
    });
    expect(granted.marketingConsentAt).not.toBeNull();

    // Não marcar, ou marcar de novo, mantém o aceite como estava.
    await order('desmarcado', false);
    await order('de-novo', true);
    expect(await customerOf(owner)).toMatchObject({
      marketingConsentAt: granted.marketingConsentAt,
      marketingConsentSource: 'site',
      marketingOptOutAt: null,
    });

    // Quem saiu continua fora sem a caixa, e volta se marcar.
    await http()
      .put(`/api/v1/customers/${granted.id}/marketing-consent`)
      .set(auth(token))
      .send({ granted: false })
      .expect(200);
    await order('saiu', false);
    expect((await customerOf(owner)).marketingOptOutAt).not.toBeNull();
    await order('voltou', true);
    expect((await customerOf(owner)).marketingOptOutAt).toBeNull();

    const audit = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.count({
        where: {
          companyId: owner.company.id,
          action: 'customer.marketing_consent_granted',
        },
      }),
    );
    expect(audit).toBe(2);
    expect((await customerOf(other)).marketingConsentAt).toBeNull();

    // A equipe não registra a origem `site` à mão.
    await http()
      .put(`/api/v1/customers/${granted.id}/marketing-consent`)
      .set(auth(token))
      .send({ granted: true, source: 'site' })
      .expect(400);
  });

  it('concorrência: mesma chave gera um pedido; pedidos simultâneos têm números distintos', async () => {
    const owner = await registerCompany(app);
    const { variantId, key } = await setup(owner, 5);
    const body = orderBody(variantId, { ref: 'paralelo' });

    const same = await Promise.all([
      createOrder(key, body, 'mesma-chave'),
      createOrder(key, body, 'mesma-chave'),
    ]);
    const statuses = same.map((response) => response.status).sort();
    expect(statuses[0]).toBe(201);
    // A segunda chamada devolve o mesmo pedido ou avisa que está em curso.
    if (statuses[1] !== 201)
      expect(
        same.find((response) => response.status !== 201)!.body.error.code,
      ).toBe('IDEMPOTENCY_IN_PROGRESS');

    const parallel = await Promise.all(
      [1, 2, 3].map((index) =>
        createOrder(key, orderBody(variantId), `paralelo-${index}`).expect(201),
      ),
    );
    const numbers = parallel.map((response) => response.body.number).sort();
    expect(numbers).toEqual([1002, 1003, 1004]);
    const count = await prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrder.count({ where: { companyId: owner.company.id } }),
    );
    expect(count).toBe(4);
  });

  it('isolamento entre empresas e credenciais; permissão da equipe', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const setA = await setup(a);
    const setB = await setup(b);

    await createOrder(setA.key, orderBody(setA.variantId), 'a1').expect(201);
    // Cada empresa tem a própria numeração.
    const fromB = await createOrder(
      setB.key,
      orderBody(setB.variantId),
      'b1',
    ).expect(201);
    expect(fromB.body.number).toBe(1001);

    // A variação de A não existe para o canal de B.
    const foreign = await createOrder(
      setB.key,
      orderBody(setA.variantId),
      'b2',
    ).expect(409);
    expect(foreign.body.error.code).toBe('VARIANT_UNAVAILABLE');

    // Outra credencial da mesma empresa não vê o pedido.
    const otherKey = await credential(a.accessToken);
    await http()
      .get('/api/v1/storefront/orders/1001')
      .set(auth(otherKey))
      .expect(404);
    await http()
      .get('/api/v1/storefront/orders/abc')
      .set(auth(setA.key))
      .expect(404);

    // A equipe de B não acha o pedido de A.
    const idA = await orderId(a, 1001);
    await http()
      .get(`/api/v1/orders/${idA}`)
      .set(auth(b.accessToken))
      .expect(404);
    await http()
      .post(`/api/v1/orders/${idA}/payments`)
      .set(auth(b.accessToken))
      .send({ paymentMethodId: setB.pixId, amount: '200' })
      .expect(404);

    // Credencial só de catálogo não cria pedido.
    const catalogOnly = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(a.accessToken))
      .send({ name: 'Só catálogo', scopes: ['catalog:read'] })
      .expect(201);
    await createOrder(
      catalogOnly.body.credential,
      orderBody(setA.variantId),
      'sem-escopo',
    ).expect(403);

    // Estoquista não vê pedidos.
    const stock = await switchRole(app, a, 'inventory');
    await http().get('/api/v1/orders').set(auth(stock)).expect(403);
  });
});
