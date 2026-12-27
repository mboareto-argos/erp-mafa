import {
  storefrontCreateOrderRequestSchema,
  type StorefrontOrder,
  type StorefrontOrderStatus,
} from '@erp-mafa/storefront-contracts';

type Reply = { status: number; body: unknown };

/** API de canal em memória, com a idempotência do ERP. */
export class FakeErp {
  orders = new Map<number, StorefrontOrder>();
  requests: { path: string; body: string; key: string | null }[] = [];
  /** Resposta forçada para a próxima chamada; `perdida`: executa e cai. */
  next: Reply | 'offline' | 'perdida' | null = null;
  payment: 'pending' | 'confirmed' | 'under_review' = 'pending';
  returnUrls: string[] = [];
  private static last = 1000;

  fetch: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname.replace(/^.*\/storefront/, '');
    const body = String(init?.body ?? '');
    const key = new Headers(init?.headers).get('idempotency-key');
    this.requests.push({ path, body, key });
    const forced = this.next;
    this.next = null;
    if (forced === 'offline') throw new TypeError('fetch failed');
    const reply =
      forced && forced !== 'perdida'
        ? forced
        : this.route(path, init?.method ?? 'GET', body);
    if (forced === 'perdida') throw new TypeError('fetch failed');
    return Response.json(reply.body, { status: reply.status });
  };

  set(number: number, status: StorefrontOrderStatus) {
    const now = new Date().toISOString();
    const order = this.orders.get(number)!;
    this.orders.set(number, {
      ...order,
      status,
      expiresAt: status === 'awaiting_payment' ? order.expiresAt : null,
      paidAt: ['paid', 'preparing', 'shipped', 'delivered'].includes(status)
        ? now
        : order.paidAt,
      shippedAt: ['shipped', 'delivered'].includes(status) ? now : null,
      deliveredAt: status === 'delivered' ? now : null,
      cancelledAt: status === 'cancelled' ? now : null,
    });
  }

  static error = (
    status: number,
    code: string,
    details?: Record<string, unknown>,
  ): Reply => ({ status, body: { error: { code, message: code, details } } });

  private route(path: string, method: string, body: string): Reply {
    const ok = (value: unknown) => ({ status: 200, body: value });
    if (path === '/orders' && method === 'POST') {
      const input = storefrontCreateOrderRequestSchema.parse(JSON.parse(body));
      const same = [...this.orders.values()].find(
        (order) => order.externalReference === input.externalReference,
      );
      if (same) return ok(same);
      const order: StorefrontOrder = {
        number: ++FakeErp.last,
        externalReference: input.externalReference,
        status: 'awaiting_payment',
        total: input.items
          .reduce((sum, i) => sum + Number(i.unitPrice) * i.quantity, 0)
          .toFixed(2),
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        paidAt: null,
        shippedAt: null,
        deliveredAt: null,
        cancelledAt: null,
        items: input.items.map((item) => ({
          ...item,
          fulfillment: 'reserved',
        })),
        gift: Boolean(input.gift),
        delivery: {
          minBusinessDays: 5,
          maxBusinessDays: 10,
          city: input.shippingAddress.city,
          state: input.shippingAddress.state,
        },
      };
      this.orders.set(order.number, order);
      return ok(order);
    }
    const [, id, action] = /^\/orders\/(\d+)(\/.+)?$/.exec(path) ?? [];
    const order = this.orders.get(Number(id));
    if (!order) return FakeErp.error(404, 'ORDER_NOT_FOUND');
    switch (action) {
      case undefined:
        return ok(order);
      case '/cancel':
        this.set(order.number, 'cancelled');
        return ok(this.orders.get(order.number));
      case '/payment':
        this.returnUrls.push(JSON.parse(body).returnUrl);
        return ok({
          checkoutUrl: 'https://pagar.example.test/x',
          amount: order.total,
          expiresAt: order.expiresAt,
        });
      case '/payment/check':
        if (this.payment === 'confirmed') this.set(order.number, 'paid');
        return ok({
          payment: this.payment,
          orderStatus: this.orders.get(order.number)!.status,
        });
      default:
        return FakeErp.error(404, 'SEM_ROTA');
    }
  }
}
