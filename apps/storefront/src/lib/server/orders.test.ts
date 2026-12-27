import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@/generated/prisma/client';
import { checkoutSchema, type OrderItem } from '@/lib/order';
import { FakeErp } from '@/test/fake-erp';
import type { EmailMessage } from './email';
import {
  accessValue,
  linkToken,
  trackingUrl,
  validAccess,
} from './order-access';
import {
  cancelUnpaid,
  notifyCustomer,
  openPayment,
  orderByLink,
  orderNotified,
  paymentReturned,
  placeOrder,
  purgePersonalData,
  revokeLink,
  syncOrder,
  type OrderDeps,
} from './orders';
import { withinLimit } from './rate-limit';

// Banco de verdade: os limites e o "uma vez só" dependem dele. No CI a
// variável existe sempre; sem ela, o CI falha em vez de pular.
const url = process.env.STOREFRONT_TEST_DATABASE_URL;
if (!url && process.env.CI && process.env.GITHUB_ACTIONS)
  throw new Error('STOREFRONT_TEST_DATABASE_URL ausente no CI.');
if (url && !new URL(url).pathname.endsWith('_test'))
  throw new Error('Os testes só rodam em banco com nome terminado em _test.');

const VARIANT = '11111111-1111-4111-8111-111111111111';
const PERSONAL = {
  name: 'Fulana Teste',
  whatsapp: '11987654321',
  cpf: '52998224725',
  street: 'Rua das Acácias',
  district: 'Vila Exemplo',
  complement: 'Bloco Azul',
  cep: '09010000',
  message: 'Feliz aniversário, querida',
};
const ITEMS: OrderItem[] = [
  {
    variantId: VARIANT,
    slug: 'al-noble',
    name: 'Al Noble <b>',
    detail: 'Frasco de 100 ml',
    quantity: 2,
    unitPrice: '199.90',
  },
];

const input = (data: { email?: string; attempt?: string } = {}) =>
  checkoutSchema.parse({
    attempt: data.attempt ?? randomUUID(),
    lines: [{ variantId: VARIANT, quantity: 2, price: '199.90' }],
    customer: {
      name: PERSONAL.name,
      email: data.email ?? `${randomUUID()}@example.test`,
      whatsapp: PERSONAL.whatsapp,
      cpf: PERSONAL.cpf,
    },
    address: {
      cep: PERSONAL.cep,
      street: PERSONAL.street,
      number: '10',
      complement: PERSONAL.complement,
      district: PERSONAL.district,
      city: 'Santo André',
      state: 'SP',
    },
    gift: { message: PERSONAL.message },
    marketingConsent: false,
  });

describe.skipIf(!url)('pedido no site', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let erp: FakeErp;
  let sent: EmailMessage[];
  let failEmail: boolean;
  let failures: [string, unknown][];
  let deps: OrderDeps;

  beforeEach(async () => {
    vi.stubEnv('SITE_SECRET', 'segredo-de-teste-com-mais-de-32-caracteres');
    await db.order.deleteMany();
    await db.rateLimit.deleteMany();
    erp = new FakeErp();
    sent = [];
    failEmail = false;
    failures = [];
    deps = {
      db,
      erp: { baseUrl: 'https://erp.example.test/api/v1', credential: 'x' },
      email: {
        async send(message) {
          if (failEmail) throw new Error('fora do ar');
          sent.push(message);
        },
      },
      site: new URL('https://loja.example.test'),
      onFailure: (event, error) => void failures.push([event, error]),
      fetchImpl: (...args) => erp.fetch(...args),
    };
  });
  afterAll(() => db.$disconnect());

  const place = async (data = input()) => {
    const result = await placeOrder(deps, data, ITEMS);
    if (!result.ok) throw new Error(result.error.reason);
    return result.order;
  };
  const signal = (order: { id: string; number: number | null }) => ({
    externalReference: order.id,
    number: order.number!,
  });
  const reload = (id: string) => db.order.findUniqueOrThrow({ where: { id } });

  it('cria uma vez só, com a mesma chave no reenvio', async () => {
    const data = input();
    const first = await place(data);
    const again = await place(data);
    expect(again.id).toBe(first.id);
    expect(erp.orders.size).toBe(1);
    expect(erp.requests[0].key).toBe(first.id);
    expect(first).toMatchObject({ status: 'awaiting_payment' });
    expect(first.total.toString()).toBe('399.8');
  });

  it('resposta perdida: o reenvio encontra o mesmo pedido', async () => {
    const data = input();
    erp.next = 'perdida';
    expect(await placeOrder(deps, data, ITEMS)).toEqual({
      ok: false,
      error: { reason: 'sem_resposta' },
    });
    await place(data);
    expect(erp.orders.size).toBe(1);
  });

  it('referência que já existe no ERP é retomada', async () => {
    const data = input();
    const order = await place(data);
    await db.order.deleteMany();
    erp.next = FakeErp.error(409, 'ORDER_ALREADY_EXISTS', {
      number: order.number,
    });
    expect((await place(data)).number).toBe(order.number);
  });

  it('não grava dado pessoal além do e-mail', async () => {
    const order = await place();
    await openPayment(deps, order);
    await notifyCustomer(deps, order);
    const stored = JSON.stringify([
      await db.order.findMany(),
      await db.orderEmail.findMany(),
      await db.paymentReturn.findMany(),
    ]);
    for (const value of Object.values(PERSONAL))
      expect(stored).not.toContain(value);
    expect(stored).not.toContain(linkToken(order));
    const email = JSON.stringify(sent);
    for (const value of Object.values(PERSONAL))
      expect(email).not.toContain(value);
  });

  it('recusa do ERP não deixa pedido para trás', async () => {
    erp.next = FakeErp.error(409, 'PRICE_CHANGED', { items: [] });
    expect(await placeOrder(deps, input(), ITEMS)).toEqual({
      ok: false,
      error: { reason: 'preco_mudou' },
    });
    erp.next = FakeErp.error(409, 'OUT_OF_STOCK', {
      productVariantId: VARIANT,
    });
    expect(await placeOrder(deps, input(), ITEMS)).toEqual({
      ok: false,
      error: { reason: 'indisponivel', variantIds: [VARIANT] },
    });
    expect(await db.order.count()).toBe(0);
  });

  it('recusa o quarto pedido não pago do mesmo e-mail, até em paralelo', async () => {
    const email = 'limite@example.test';
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        placeOrder(deps, input({ email }), ITEMS),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(erp.orders.size).toBe(3);
    // Um foi pago e o aviso ainda não chegou: o site confere antes de recusar.
    erp.set([...erp.orders.keys()][0], 'paid');
    expect((await placeOrder(deps, input({ email }), ITEMS)).ok).toBe(true);
    expect((await placeOrder(deps, input({ email }), ITEMS)).ok).toBe(false);
  });

  it('volta do pagamento: só confirmed mostra pago, e uma vez só', async () => {
    const order = await place();
    expect((await openPayment(deps, order)).ok).toBe(true);
    // Abrir de novo antes de voltar mantém o mesmo endereço.
    await openPayment(deps, order);
    expect(new Set(erp.returnUrls).size).toBe(1);
    const token = erp.returnUrls[0].split('/').at(-1)!;
    expect(token).not.toBe(linkToken(order));
    const refs = { orderNsu: 'a', slug: 'b', transactionNsu: 'c' };

    const first = await paymentReturned(deps, token, refs);
    expect(first).toMatchObject({
      firstUse: true,
      order: { status: 'awaiting_payment' },
    });
    erp.payment = 'confirmed';
    const second = await paymentReturned(deps, token, refs);
    expect(second).toMatchObject({
      firstUse: false,
      order: { status: 'paid' },
    });
    expect(await paymentReturned(deps, 'inventado', refs)).toBeNull();
  });

  it('volta com o ERP fora do ar não muda o estado', async () => {
    const order = await place();
    await openPayment(deps, order);
    const token = erp.returnUrls[0].split('/').at(-1)!;
    erp.next = 'offline';
    const result = await paymentReturned(deps, token, {
      orderNsu: 'a',
      slug: 'b',
      transactionNsu: 'c',
    });
    expect(result?.order.status).toBe('awaiting_payment');
    expect(failures[0][0]).toBe('volta_sem_conferencia');
  });

  it('pedido pago ou cancelado não abre pagamento', async () => {
    const order = await place();
    const cancelled = await cancelUnpaid(deps, order);
    expect(cancelled.status).toBe('cancelled');
    expect(await openPayment(deps, cancelled)).toEqual({
      ok: false,
      reason: 'encerrado',
    });
  });

  it('link abre só o seu pedido e morre revogado ou vencido', async () => {
    const [a, b] = [await place(), await place()];
    expect((await orderByLink(deps, linkToken(a)))?.id).toBe(a.id);
    expect(await orderByLink(deps, 'x'.repeat(43))).toBeNull();
    const cookie = accessValue(a);
    expect(validAccess(a, cookie)).toBe(true);
    expect(validAccess(b, cookie)).toBe(false);
    expect(validAccess(a, cookie, Date.now() + 31 * 86_400_000)).toBe(false);

    const renewed = await revokeLink(deps, a);
    expect(await orderByLink(deps, linkToken(a))).toBeNull();
    expect(validAccess(renewed, cookie)).toBe(false);
    expect((await orderByLink(deps, linkToken(renewed)))?.id).toBe(a.id);

    const old = new Date(Date.now() - 91 * 86_400_000);
    await db.order.update({ where: { id: b.id }, data: { deliveredAt: old } });
    expect(await orderByLink(deps, linkToken(b))).toBeNull();
    await purgePersonalData(db);
    expect((await reload(b.id)).email).toBeNull();
    expect((await reload(a.id)).email).not.toBeNull();
  });

  it('aviso: consulta o ERP, um e-mail por estado, sem voltar', async () => {
    const order = await place();
    await orderNotified(deps, signal(order));
    await orderNotified(deps, signal(order));
    expect(sent.map((m) => m.subject)).toEqual([
      `Pedido ${order.number} recebido | MAFA Store`,
    ]);
    // Avisos de "pago" e "enviado" chegam fora de ordem: vale o ERP.
    erp.set(order.number!, 'shipped');
    await orderNotified(deps, signal(order));
    await orderNotified(deps, signal(order));
    expect((await reload(order.id)).status).toBe('shipped');
    expect(sent).toHaveLength(2);
    expect(sent[1].subject).toContain('a caminho');
  });

  it('resposta atrasada do ERP não desfaz a mais nova', async () => {
    const order = await place();
    let release = () => {};
    const slow: OrderDeps = {
      ...deps,
      fetchImpl: async (...args) => {
        const response = await erp.fetch(...args);
        await new Promise<void>((resolve) => (release = resolve));
        return response;
      },
    };
    const late = syncOrder(slow, order.id, order.number!);
    await new Promise((resolve) => setTimeout(resolve, 20));
    erp.set(order.number!, 'paid');
    await syncOrder(deps, order.id, order.number!);
    release();
    expect((await late).order.status).toBe('paid');
  });

  it('e-mail que falhou é tentado de novo com a mesma chave', async () => {
    const order = await place();
    failEmail = true;
    await expect(notifyCustomer(deps, order)).rejects.toThrow('fora do ar');
    failEmail = false;
    // Outro envio pode estar em curso: espera um minuto.
    await expect(notifyCustomer(deps, order)).rejects.toThrow('em envio');
    await notifyCustomer(deps, order, Date.now() + 61_000);
    await notifyCustomer(deps, order, Date.now() + 122_000);
    expect(sent).toHaveLength(1);
    expect(sent[0].idempotencyKey).toBe(`recebido/${order.id}/1`);
  });

  it('envios juntos do mesmo estado mandam um e-mail', async () => {
    const order = await place();
    await Promise.allSettled(
      Array.from({ length: 5 }, () => notifyCustomer(deps, order)),
    );
    expect(sent).toHaveLength(1);
  });

  it('e-mail escapa o texto do catálogo e leva o link', async () => {
    const order = await place();
    await notifyCustomer(deps, order);
    expect(sent[0].html).toContain('Al Noble &lt;b&gt;');
    expect(sent[0].text).toContain(trackingUrl(order, deps.site));
  });

  it('pedido sem resposta aparece pelo aviso; de outro canal, é ignorado', async () => {
    const data = input();
    erp.next = 'perdida';
    await placeOrder(deps, data, ITEMS);
    const [number] = erp.orders.keys();
    const { externalReference } = erp.orders.get(number)!;
    erp.set(number, 'cancelled');
    await orderNotified(deps, { externalReference, number });
    expect(await reload(externalReference)).toMatchObject({
      number,
      status: 'cancelled',
    });
    // O cliente nunca soube deste pedido: nenhum e-mail de cancelamento.
    expect(sent).toHaveLength(0);
    await orderNotified(deps, { externalReference: 'teste-manual', number });
    await orderNotified(deps, { externalReference: randomUUID(), number });
  });

  it('limite por IP conta por ação e guarda só um HMAC', async () => {
    vi.stubEnv('LIMIT_ORDERS_PER_IP_HOUR', '2');
    const ip = '203.0.113.7';
    const hits = [];
    for (let i = 0; i < 3; i++) hits.push(await withinLimit(db, 'pedido', ip));
    expect(hits).toEqual([true, true, false]);
    expect(await withinLimit(db, 'pedido', '203.0.113.8')).toBe(true);
    expect(await withinLimit(db, 'cep', ip)).toBe(true);
    // Na janela seguinte, recomeça e limpa a anterior.
    expect(await withinLimit(db, 'pedido', ip, Date.now() + 3_600_000)).toBe(
      true,
    );
    const rows = await db.rateLimit.findMany();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('203.0.113');
  });
});
