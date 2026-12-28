/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import {
  WEBHOOK_HEADERS,
  WEBHOOK_SECRET_PATTERN,
  webhookEventSchema,
} from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../src/prisma/prisma.service';
import { EventDispatcherService } from '../../src/modules/events/event-dispatcher.service';
import { ImmediateDispatchService } from '../../src/modules/events/immediate-dispatch.service';
import { OnlineOrdersService } from '../../src/modules/sales/orders/online-orders.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { switchRole } from './utils/role-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

type Session = Awaited<ReturnType<typeof registerCompany>>;

type Received = {
  headers: Record<string, string | string[] | undefined>;
  body: string;
};

// Servidor local no lugar do site: grava o que chega e responde com o código
// escolhido no teste.
async function startReceiver() {
  const received: Received[] = [];
  const state = { status: 200 };
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      received.push({ headers: req.headers, body });
      res.statusCode = state.status;
      res.end('ok');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/webhooks/erp`,
    received,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// Fase 3, PR-H (ADR-0013; ADR-0023; D21, D22): outbox gravada na mesma
// transação, despachante com webhook assinado, novas tentativas, evento falho
// visível e reenviável, limpeza das reservas vencidas e isolamento.
describe('Eventos e webhooks (integração, multiempresa)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let dispatcher: EventDispatcherService;
  let orders: OnlineOrdersService;
  let receiver: Awaited<ReturnType<typeof startReceiver>>;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const MINUTE = 60_000;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    dispatcher = app.get(EventDispatcherService);
    orders = app.get(OnlineOrdersService);
    receiver = await startReceiver();
  });

  beforeEach(() => {
    receiver.received.length = 0;
    receiver.state.status = 200;
  });

  afterAll(async () => {
    await receiver.close();
    await app.close();
  });

  // Perfume publicado no site, Santo André atendida, Pix e credencial com
  // webhook no receptor local.
  async function setup(owner: Session, stock = 2) {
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
      .send({ name: `Conta ${counter}` })
      .expect(201);
    const pix = await createPaymentMethod(app, token, {
      type: 'pix',
      name: `Pix ${counter}`,
      financialAccountId: account.body.id,
    });
    const created = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(token))
      .send({
        name: `Site ${counter}`,
        scopes: ['catalog:read', 'orders:read', 'orders:write'],
      })
      .expect(201);
    return {
      productId: product.id as string,
      variantId,
      pixId: pix.id as string,
      key: created.body.credential as string,
      clientId: created.body.id as string,
    };
  }

  const setWebhook = (token: string, clientId: string, url = receiver.url) =>
    http()
      .put(`/api/v1/integrations/clients/${clientId}/webhook`)
      .set(auth(token))
      .send({ url });

  const placeOrder = (key: string, variantId: string, ref: string) =>
    http()
      .post('/api/v1/storefront/orders')
      .set(auth(key))
      .set('Idempotency-Key', ref)
      .send({
        externalReference: ref,
        customer: {
          name: 'Ana Souza',
          email: 'ana@example.com',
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

  const orderIdOf = (owner: Session, number: number) =>
    prisma.withTenant(owner.company.id, async () => {
      const order = await prisma.onlineOrder.findFirstOrThrow({
        where: { companyId: owner.company.id, number },
      });
      return order.id;
    });

  const events = (owner: Session) =>
    prisma.withTenant(owner.company.id, () =>
      prisma.outboxEvent.findMany({
        where: { companyId: owner.company.id },
        orderBy: { createdAt: 'asc' },
      }),
    );

  const run = (owner: Session, now?: Date) =>
    dispatcher.run(now, [owner.company.id]);

  const verify = (secret: string, item: Received) => {
    const timestamp = item.headers[WEBHOOK_HEADERS.timestamp] as string;
    const eventId = item.headers[WEBHOOK_HEADERS.eventId] as string;
    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${eventId}.${item.body}`)
      .digest('hex');
    return item.headers[WEBHOOK_HEADERS.signature] === `v1=${expected}`;
  };

  it('webhook configurado: pedido e catálogo geram eventos na transação, enviados assinados e coalescidos', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId, pixId, key, clientId } = await setup(owner);

    // Sem webhook, nada vai para a fila (D21: não há para onde enviar).
    await placeOrder(key, variantId, 'sem-webhook');
    expect(await events(owner)).toHaveLength(0);

    // O segredo sai uma vez; a lista nunca o mostra.
    const configured = await setWebhook(token, clientId).expect(200);
    expect(configured.body.webhookUrl).toBe(receiver.url);
    expect(configured.body.webhookSecret).toMatch(WEBHOOK_SECRET_PATTERN);
    const secret = configured.body.webhookSecret as string;
    const list = await http()
      .get('/api/v1/integrations/clients')
      .set(auth(token))
      .expect(200);
    expect(JSON.stringify(list.body)).not.toContain(secret);
    expect(JSON.stringify(list.body)).not.toMatch(/webhookSecret/);

    // Pagamento registrado: order.status_changed na mesma transação.
    const placed = await placeOrder(key, variantId, 'com-webhook');
    const id = await orderIdOf(owner, placed.body.number);
    await http()
      .post(`/api/v1/orders/${id}/payments`)
      .set(auth(token))
      .set('Idempotency-Key', `pg-${id}`)
      .send({ paymentMethodId: pixId, amount: '200.00' })
      .expect(201);

    // Duas mudanças do mesmo produto: um único catalog.updated pendente.
    await http()
      .post(`/api/v1/catalog/products/${productId}/reprice`)
      .set(auth(token))
      .send({ productVariantId: variantId, salePrice: 210, reason: 'novo' })
      .expect(201);
    await http()
      .patch(`/api/v1/catalog/products/${productId}`)
      .set(auth(token))
      .send({ shortDescription: 'Oud, rosa e açafrão.' })
      .expect(200);

    const pending = await events(owner);
    expect(pending.map((event) => [event.type, event.status]).sort()).toEqual([
      ['catalog.updated', 'pending'],
      ['order.status_changed', 'pending'],
    ]);
    expect(
      pending.find((event) => event.type === 'order.status_changed')!.payload,
    ).toEqual({
      number: placed.body.number,
      externalReference: 'com-webhook',
      status: 'paid',
      previousStatus: 'awaiting_payment',
    });

    const summary = await run(owner);
    expect(summary).toMatchObject({ delivered: 2, failed: 0 });
    expect(receiver.received).toHaveLength(2);
    for (const item of receiver.received) {
      expect(verify(secret, item)).toBe(true);
      // Corpo alterado ou outro segredo: a assinatura não confere.
      expect(verify(secret, { ...item, body: `${item.body} ` })).toBe(false);
      expect(verify('whsec_outro', item)).toBe(false);
      const event = webhookEventSchema.parse(JSON.parse(item.body));
      expect(item.headers[WEBHOOK_HEADERS.eventId]).toBe(event.id);
      expect(item.headers[WEBHOOK_HEADERS.eventType]).toBe(event.type);
      const age =
        Date.now() / 1000 - Number(item.headers[WEBHOOK_HEADERS.timestamp]);
      expect(age).toBeLessThan(60);
      // Só ids e estado: nada de cliente, custo ou margem.
      expect(item.body).not.toMatch(/cost|margin|email|cpf|Ana/i);
    }
    const catalog = receiver.received
      .map((item) => webhookEventSchema.parse(JSON.parse(item.body)))
      .find((event) => event.type === 'catalog.updated');
    expect(catalog?.data).toMatchObject({ productId });
    expect(
      (await events(owner)).every((event) => event.status === 'delivered'),
    ).toBe(true);

    // Nova execução sem pendentes: nada é reenviado.
    await run(owner);
    expect(receiver.received).toHaveLength(2);

    // Estoque zerado e reposto: a disponibilidade no site muda e o gatilho
    // de saldo gera catalog.updated (sem nenhuma chamada da aplicação).
    const { variantId: emptyVariant, productId: emptyProduct } = await setup(
      owner,
      0,
    );
    // O cadastro do produto novo já gerou eventos; envia antes de medir.
    await run(owner);
    const before = (await events(owner)).length;
    await receiveStock(app, token, emptyVariant, 1, 100);
    const after = await events(owner);
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)).toMatchObject({
      type: 'catalog.updated',
      payload: expect.objectContaining({ productId: emptyProduct }),
    });
  });

  // Fase 5, PR-B: a ficha olfativa também sai no site.
  it('ficha aprovada ou alterada, termo renomeado e referências geram catalog.updated', async () => {
    const owner = await registerCompany(app);
    const other = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, clientId } = await setup(owner);
    const { productId: noProfile } = await setup(owner);
    await setWebhook(token, clientId).expect(200);
    const foreign = await setup(other);
    await setWebhook(other.accessToken, foreign.clientId).expect(200);

    const terms = (
      await http()
        .get('/api/v1/catalog/olfactory-terms')
        .set(auth(token))
        .expect(200)
    ).body as { id: string; kind: string }[];
    const of = (kind: string) => terms.filter((term) => term.kind === kind);
    const profileUrl = `/api/v1/catalog/products/${productId}/olfactory-profile`;
    const save = () =>
      http()
        .put(profileUrl)
        .set(auth(token))
        .send({
          familyId: of('family')[0].id,
          fixation: 4,
          projection: 3,
          notesUndisclosed: true,
          auraColors: [],
          notes: [],
          accords: [],
          axes: of('axis').map((term) => ({ termId: term.id, value: 5 })),
          contexts: of('context').map((term) => ({
            termId: term.id,
            score: 50,
          })),
          sensations: [of('sensation')[0].id],
          references: [
            {
              type: 'similaridade_validada',
              name: 'Referência',
              brand: 'Marca',
            },
          ],
        })
        .expect(200);
    const approve = () =>
      http().post(`${profileUrl}/approve`).set(auth(token)).expect(201);
    const rename = (id: string, name: string) =>
      http()
        .patch(`/api/v1/catalog/olfactory-terms/${id}`)
        .set(auth(token))
        .send({ name })
        .expect(200);
    const references = (publishOlfactoryReferences: boolean) =>
      http()
        .patch('/api/v1/integrations/settings')
        .set(auth(token))
        .send({ publishOlfactoryReferences })
        .expect(200);
    // Produtos avisados pela ação, com a fila esvaziada depois.
    const notified = async (action: () => PromiseLike<unknown>) => {
      await action();
      const pending = (await events(owner)).filter(
        (event) => event.status === 'pending',
      );
      await run(owner);
      return pending.map(
        (event) => (event.payload as { productId: string }).productId,
      );
    };

    // Em revisão, a ficha não está no site: nada a avisar.
    expect(await notified(save)).toEqual([]);
    expect(await notified(() => references(true))).toEqual([]);
    expect(await notified(approve)).toEqual([productId]);
    // Aprovar de novo ou repetir a mesma configuração não muda nada.
    expect(await notified(approve)).toEqual([]);
    expect(await notified(() => references(true))).toEqual([]);
    expect(await notified(() => references(false))).toEqual([productId]);
    // Termo usado pela ficha (família ou sensação); um não usado não avisa.
    expect(
      await notified(() => rename(of('family')[0].id, 'Família nova')),
    ).toEqual([productId]);
    expect(
      await notified(() => rename(of('sensation')[0].id, 'Sensação nova')),
    ).toEqual([productId]);
    expect(
      await notified(() => rename(of('sensation')[1].id, 'Outra sensação')),
    ).toEqual([]);
    // Alterar a ficha aprovada tira a ficha do site.
    expect(await notified(save)).toEqual([productId]);
    expect(noProfile).not.toBe(productId);

    // A outra empresa não recebe nada disso.
    expect(await events(other)).toEqual([]);
  });

  it('rollback da transação de negócio não deixa evento', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { variantId, key, clientId } = await setup(owner);
    await setWebhook(token, clientId).expect(200);
    const placed = await placeOrder(key, variantId, 'rollback');
    const id = await orderIdOf(owner, placed.body.number);
    const before = (await events(owner)).length;

    // A expiração cancela o pedido e grava o evento; a transação falha
    // depois: pedido, venda e evento voltam juntos.
    await expect(
      prisma.withTenant(owner.company.id, async () => {
        await orders.expireDue(
          owner.company.id,
          new Date(Date.now() + 31 * MINUTE),
        );
        const inside = await prisma.outboxEvent.count({
          where: { companyId: owner.company.id },
        });
        expect(inside).toBe(before + 1);
        throw new Error('falha depois da mudança');
      }),
    ).rejects.toThrow('falha depois da mudança');

    expect(await events(owner)).toHaveLength(before);
    const order = await prisma.withTenant(owner.company.id, () =>
      prisma.onlineOrder.findUniqueOrThrow({ where: { id } }),
    );
    expect(order.status).toBe('awaiting_payment');
  });

  it('falha no envio: novas tentativas com espera, falho visível depois do limite, reenvio pela equipe', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId, clientId } = await setup(owner);
    await setWebhook(token, clientId).expect(200);
    await http()
      .post(`/api/v1/catalog/products/${productId}/reprice`)
      .set(auth(token))
      .send({ productVariantId: variantId, salePrice: 220, reason: 'novo' })
      .expect(201);
    const [event] = await events(owner);

    // Site fora do ar: o evento continua pendente, com espera de 1 minuto.
    receiver.state.status = 503;
    const startedAt = Date.now();
    expect(await run(owner)).toMatchObject({ delivered: 0, retrying: 1 });
    let current = (await events(owner))[0];
    expect(current).toMatchObject({
      id: event.id,
      status: 'pending',
      attempts: 1,
      lastStatusCode: 503,
      lastError: 'Resposta HTTP 503.',
    });
    const wait = current.nextAttemptAt.getTime() - startedAt;
    expect(wait).toBeGreaterThanOrEqual(MINUTE - 1000);
    expect(wait).toBeLessThan(MINUTE + 10_000);

    // Antes da hora, não tenta de novo.
    await run(owner);
    expect(receiver.received).toHaveLength(1);

    // Na décima tentativa sem sucesso, o evento fica falho.
    await prisma.withTenant(owner.company.id, () =>
      prisma.outboxEvent.update({
        where: { id: event.id },
        data: { attempts: 9, nextAttemptAt: new Date(Date.now() - 1000) },
      }),
    );
    expect(await run(owner)).toMatchObject({ failed: 1 });
    current = (await events(owner))[0];
    expect(current).toMatchObject({ status: 'failed', attempts: 10 });
    expect(current.failedAt).not.toBeNull();

    // Visível para a equipe, com contagem por estado.
    const failed = await http()
      .get('/api/v1/integrations/events?status=failed')
      .set(auth(token))
      .expect(200);
    expect(failed.body).toMatchObject({
      total: 1,
      counts: { failed: 1, pending: 0 },
      items: [
        {
          id: event.id,
          type: 'catalog.updated',
          status: 'failed',
          attempts: 10,
          lastStatusCode: 503,
          integrationClient: { id: clientId },
        },
      ],
    });
    expect(JSON.stringify(failed.body)).not.toMatch(/whsec_|webhookSecret/);

    // Reenvio: volta para a fila do zero e chega quando o site responde.
    const retried = await http()
      .post(`/api/v1/integrations/events/${event.id}/retry`)
      .set(auth(token))
      .expect(201);
    expect(retried.body).toMatchObject({ status: 'pending', attempts: 0 });
    const again = await http()
      .post(`/api/v1/integrations/events/${event.id}/retry`)
      .set(auth(token))
      .expect(409);
    expect(again.body.error.code).toBe('EVENT_NOT_FAILED');
    receiver.state.status = 200;
    expect(await run(owner)).toMatchObject({ delivered: 1 });
    // O mesmo id do evento em todas as tentativas: o site ignora repetições.
    const ids = new Set(
      receiver.received.map((item) => item.headers[WEBHOOK_HEADERS.eventId]),
    );
    expect([...ids]).toEqual([event.id]);
    const audit = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.findFirst({
        where: { companyId: owner.company.id, action: 'outbox_event.retried' },
      }),
    );
    expect(audit?.entityId).toBe(event.id);
  });

  // ADR-0027: sem chamar o job em nenhum momento.
  describe('envio logo após a mudança', () => {
    let immediate: ImmediateDispatchService;

    beforeAll(() => {
      immediate = app.get(ImmediateDispatchService);
    });
    afterEach(async () => {
      immediate.enabled = false;
      await immediate.idle();
    });

    const types = () =>
      receiver.received.map((item) => item.headers[WEBHOOK_HEADERS.eventType]);

    it('pagamento, preço e estoque chegam ao site sem o job, só da empresa certa', async () => {
      const owner = await registerCompany(app);
      const other = await registerCompany(app);
      const token = owner.accessToken;
      const { productId, variantId, pixId, key, clientId } = await setup(owner);
      await setWebhook(token, clientId).expect(200);
      const foreign = await setup(other);
      await setWebhook(other.accessToken, foreign.clientId).expect(200);
      await http()
        .post(`/api/v1/catalog/products/${foreign.productId}/reprice`)
        .set(auth(other.accessToken))
        .send({
          productVariantId: foreign.variantId,
          salePrice: 230,
          reason: 'novo',
        })
        .expect(201);
      const placed = await placeOrder(key, variantId, 'imediato');
      const id = await orderIdOf(owner, placed.body.number);
      immediate.enabled = true;

      await http()
        .post(`/api/v1/orders/${id}/payments`)
        .set(auth(token))
        .set('Idempotency-Key', `pg-${id}`)
        .send({ paymentMethodId: pixId, amount: '200.00' })
        .expect(201);
      await immediate.idle();
      expect(types()).toEqual(['order.status_changed']);

      receiver.received.length = 0;
      await http()
        .post(`/api/v1/catalog/products/${productId}/reprice`)
        .set(auth(token))
        .send({ productVariantId: variantId, salePrice: 210, reason: 'novo' })
        .expect(201);
      await immediate.idle();
      expect(types()).toEqual(['catalog.updated']);

      // Estoque: o evento nasce no gatilho do banco, sem a aplicação saber.
      const empty = await setup(owner, 0);
      await immediate.idle();
      receiver.received.length = 0;
      await receiveStock(app, token, empty.variantId, 1, 100);
      await immediate.idle();
      expect(types()).toContain('catalog.updated');

      expect(
        (await events(owner)).every((event) => event.status === 'delivered'),
      ).toBe(true);
      // A mudança de uma empresa não mexe na fila da outra.
      expect((await events(other)).map((event) => event.status)).toEqual([
        'pending',
      ]);
    });

    it('nada sai antes do commit nem depois de rollback', async () => {
      const owner = await registerCompany(app);
      const { variantId, key, clientId } = await setup(owner);
      await setWebhook(owner.accessToken, clientId).expect(200);
      await placeOrder(key, variantId, 'antes-do-commit');
      const later = new Date(Date.now() + 31 * MINUTE);
      immediate.enabled = true;
      const pause = () => new Promise((resolve) => setTimeout(resolve, 300));

      await expect(
        prisma.withTenant(owner.company.id, async () => {
          await orders.expireDue(owner.company.id, later);
          await pause();
          throw new Error('falha depois da mudança');
        }),
      ).rejects.toThrow('falha depois da mudança');
      await pause();
      expect(receiver.received).toHaveLength(0);

      await prisma.withTenant(owner.company.id, async () => {
        await orders.expireDue(owner.company.id, later);
        await pause();
        expect(receiver.received).toHaveLength(0);
      });
      await immediate.idle();
      expect(types()).toContain('order.status_changed');
    });

    it('site ou envio com falha não afeta a operação, e o evento fica para o job', async () => {
      const owner = await registerCompany(app);
      const token = owner.accessToken;
      const { productId, variantId, clientId } = await setup(owner);
      await setWebhook(token, clientId).expect(200);
      immediate.enabled = true;
      const reprice = (salePrice: number) =>
        http()
          .post(`/api/v1/catalog/products/${productId}/reprice`)
          .set(auth(token))
          .send({ productVariantId: variantId, salePrice, reason: 'novo' })
          .expect(201);

      receiver.state.status = 503;
      await reprice(240);
      await immediate.idle();
      expect(await events(owner)).toMatchObject([
        { status: 'pending', attempts: 1, lastStatusCode: 503 },
      ]);

      const flush = jest
        .spyOn(dispatcher, 'flush')
        .mockRejectedValue(new Error('banco fora'));
      await reprice(250);
      await immediate.idle();
      expect(flush).toHaveBeenCalled();
      flush.mockRestore();
      immediate.enabled = false;

      receiver.state.status = 200;
      await prisma.withTenant(owner.company.id, () =>
        prisma.outboxEvent.updateMany({
          where: { companyId: owner.company.id, status: 'pending' },
          data: { nextAttemptAt: new Date(Date.now() - 1000) },
        }),
      );
      expect(await run(owner)).toMatchObject({ delivered: 1 });
    });

    it('não segura a resposta e faz um envio por vez na mesma empresa', async () => {
      const owner = await registerCompany(app);
      const token = owner.accessToken;
      const { productId, variantId, clientId } = await setup(owner);
      await setWebhook(token, clientId).expect(200);
      let active = 0;
      let highest = 0;
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const flush = jest.spyOn(dispatcher, 'flush');
      flush.mockImplementation(async () => {
        highest = Math.max(highest, (active += 1));
        await gate;
        active -= 1;
        return {} as Awaited<ReturnType<typeof dispatcher.flush>>;
      });
      immediate.enabled = true;
      // As três respostas chegam com o envio ainda parado.
      for (const salePrice of [260, 270, 280])
        await http()
          .post(`/api/v1/catalog/products/${productId}/reprice`)
          .set(auth(token))
          .send({ productVariantId: variantId, salePrice, reason: 'novo' })
          .expect(201);
      expect(flush).toHaveBeenCalledTimes(1);
      release();
      await immediate.idle();
      expect(highest).toBe(1);
      expect(flush).toHaveBeenCalledTimes(2);
      flush.mockRestore();
    });
  });

  it('job: rota protegida pelo CRON_SECRET, limpeza das reservas vencidas, aviso de promoção e descarte sem destino', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    const { productId, variantId, key, clientId } = await setup(owner);
    await setWebhook(token, clientId).expect(200);

    // D22: sem a variável, a rota fica fechada; com ela, só o Bearer certo.
    const previous = process.env.CRON_SECRET;
    delete process.env.CRON_SECRET;
    const closed = await http().get('/api/v1/jobs/dispatch').expect(503);
    expect(closed.body.error.code).toBe('JOB_NOT_CONFIGURED');
    process.env.CRON_SECRET = 'segredo-do-cron-de-teste';
    await http().get('/api/v1/jobs/dispatch').expect(401);
    await http()
      .get('/api/v1/jobs/dispatch')
      .set(auth('outro-valor'))
      .expect(401);
    // O token de um usuário não abre a rota do job.
    await http().get('/api/v1/jobs/dispatch').set(auth(token)).expect(401);

    // Pedido não pago vencido: o job cancela, libera o estoque e avisa.
    const placed = await placeOrder(key, variantId, 'vence');
    await prisma.withTenant(owner.company.id, async () => {
      const id = await prisma.onlineOrder.findFirstOrThrow({
        where: { companyId: owner.company.id, number: placed.body.number },
      });
      const past = new Date(Date.now() - MINUTE);
      await prisma.onlineOrder.update({
        where: { id: id.id },
        data: { expiresAt: past },
      });
      await prisma.stockReservation.updateMany({
        where: { saleId: id.saleId },
        data: { expiresAt: past },
      });
    });
    // Promoção agendada: o job avisa quando começa, uma vez só.
    const startsAt = new Date(Date.now() + 60 * MINUTE);
    await http()
      .post(`/api/v1/catalog/products/${productId}/promotions`)
      .set(auth(token))
      .send({
        productVariantId: variantId,
        promoPrice: '180,00',
        startsAt: startsAt.toISOString(),
        endsAt: new Date(Date.now() + 7 * 24 * 60 * MINUTE).toISOString(),
        reason: 'Natal',
      })
      .expect(201);
    expect(
      (await events(owner)).filter((e) => e.type === 'catalog.updated'),
    ).toHaveLength(0);

    const response = await http()
      .get('/api/v1/jobs/dispatch')
      .set(auth('segredo-do-cron-de-teste'))
      .expect(200);
    expect(response.body.ordersExpired).toBeGreaterThanOrEqual(1);
    const order = await http()
      .get(`/api/v1/storefront/orders/${placed.body.number}`)
      .set(auth(key))
      .expect(200);
    expect(order.body.status).toBe('cancelled');
    const balance = await prisma.withTenant(owner.company.id, () =>
      prisma.stockBalance.findFirstOrThrow({
        where: { productVariantId: variantId },
      }),
    );
    expect(Number(balance.quantityAvailable)).toBe(2);
    expect(Number(balance.quantityReserved)).toBe(0);
    const cancelled = receiver.received
      .map((item) => webhookEventSchema.parse(JSON.parse(item.body)))
      .find((event) => event.type === 'order.status_changed');
    expect(cancelled?.data).toMatchObject({
      number: placed.body.number,
      status: 'cancelled',
      previousStatus: 'awaiting_payment',
    });

    // Duas horas depois, a promoção começou: um aviso, não dois.
    const later = new Date(Date.now() + 120 * MINUTE);
    const first = await run(owner, later);
    expect(first.promotionsNotified).toBe(1);
    const second = await run(owner, later);
    expect(second.promotionsNotified).toBe(0);
    const promo = await prisma.withTenant(owner.company.id, () =>
      prisma.productPromotion.findFirstOrThrow({
        where: { companyId: owner.company.id },
      }),
    );
    expect(promo.startNotifiedAt).not.toBeNull();

    // Credencial revogada: o pendente é descartado, nunca enviado.
    await http()
      .post(`/api/v1/catalog/products/${productId}/reprice`)
      .set(auth(token))
      .send({ productVariantId: variantId, salePrice: 230, reason: 'novo' })
      .expect(201);
    await http()
      .patch(`/api/v1/integrations/clients/${clientId}/revoke`)
      .set(auth(token))
      .expect(200);
    const sentBefore = receiver.received.length;
    expect(await run(owner)).toMatchObject({ discarded: 1, delivered: 0 });
    expect(receiver.received).toHaveLength(sentBefore);
    const discarded = (await events(owner)).filter(
      (event) => event.status === 'discarded',
    );
    expect(discarded).toHaveLength(1);
    // Credencial revogada não aceita webhook novo.
    const refused = await setWebhook(token, clientId).expect(409);
    expect(refused.body.error.code).toBe('INTEGRATION_CLIENT_REVOKED');

    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
    // A rota do job percorre todas as empresas do banco de teste.
  }, 120_000);

  it('isolamento entre empresas, validação do endereço e permissão', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const setupA = await setup(a);
    const setupB = await setup(b);
    await setWebhook(a.accessToken, setupA.clientId).expect(200);
    await http()
      .post(`/api/v1/catalog/products/${setupA.productId}/reprice`)
      .set(auth(a.accessToken))
      .send({
        productVariantId: setupA.variantId,
        salePrice: 250,
        reason: 'novo',
      })
      .expect(201);
    const [eventA] = await events(a);
    expect(eventA).toBeDefined();

    // B não vê nem reenvia o evento de A, nem mexe na credencial de A.
    const listB = await http()
      .get('/api/v1/integrations/events')
      .set(auth(b.accessToken))
      .expect(200);
    expect(listB.body.total).toBe(0);
    await http()
      .post(`/api/v1/integrations/events/${eventA.id}/retry`)
      .set(auth(b.accessToken))
      .expect(404);
    await setWebhook(b.accessToken, setupA.clientId).expect(404);
    await http()
      .delete(`/api/v1/integrations/clients/${setupA.clientId}/webhook`)
      .set(auth(b.accessToken))
      .expect(404);
    // O job de B não envia o evento de A.
    expect(await run(b)).toMatchObject({ delivered: 0 });
    expect(receiver.received).toHaveLength(0);
    // Pela RLS, B não lê a outbox de A nem direto no banco.
    const leaked = await prisma.withTenant(b.company.id, () =>
      prisma.outboxEvent.findMany({ where: { id: eventA.id } }),
    );
    expect(leaked).toHaveLength(0);

    // Endereço inválido ou com usuário e senha é recusado.
    for (const url of [
      'nao-e-url',
      'ftp://site.example/x',
      'https://u:p@site.example/x',
    ])
      await setWebhook(a.accessToken, setupA.clientId, url).expect(400);

    // Remover o webhook descarta o que estava pendente.
    await http()
      .delete(`/api/v1/integrations/clients/${setupA.clientId}/webhook`)
      .set(auth(a.accessToken))
      .expect(200);
    expect(await run(a)).toMatchObject({ discarded: 1, delivered: 0 });
    expect(receiver.received).toHaveLength(0);

    // Só o proprietário gerencia integrações (D9).
    const adminToken = await switchRole(app, b, 'admin');
    await http()
      .get('/api/v1/integrations/events')
      .set(auth(adminToken))
      .expect(403);
    await setWebhook(adminToken, setupB.clientId).expect(403);
  });
});
