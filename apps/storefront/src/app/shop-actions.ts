'use server';

import { after } from 'next/server';
import { z } from 'zod';
import {
  checkoutSchema,
  digits,
  type CheckoutInput,
  type OrderItem,
} from '@/lib/order';
import { matchCart, variantDetail, type CartProduct } from '@/lib/cart';
import {
  getFreshCatalog,
  getFreshDelivery,
  getShowcase,
} from '@/lib/server/catalog';
import { logFailure } from '@/lib/server/log';
import { grantAccess, hasAccess, linkOpen } from '@/lib/server/order-access';
import {
  cancelUnpaid,
  notifyCustomer,
  openPayment,
  orderByLink,
  placeOrder,
  revokeLink,
  type Refusal,
} from '@/lib/server/orders';
import { allowed, orderDeps, shopReady } from '@/lib/server/shop';

const cartSchema = z.array(z.string().uuid()).max(50);

/** Produtos da sacola, direto do ERP. `null`: não deu para consultar. */
export async function loadCart(
  variantIds: string[],
): Promise<CartProduct[] | null> {
  const ids = cartSchema.safeParse(variantIds);
  if (!ids.success) return null;
  try {
    // Acima do limite, vale o cache: o ERP confere o preço no pedido.
    const products = (await allowed('sacola'))
      ? await getFreshCatalog()
      : await getShowcase();
    return products
      .filter(({ variants }) => variants.some((v) => ids.data.includes(v.id)))
      .map(({ slug, name, brand, image, variants }) => ({
        slug,
        name,
        brand,
        image,
        variants,
      }));
  } catch (error) {
    logFailure('sacola_indisponivel', error);
    return null;
  }
}

export type CepResult =
  | { state: 'ok'; city: string | null; uf: string | null }
  | { state: 'fora' | 'limite' | 'erro' };

export async function lookupCep(value: string): Promise<CepResult> {
  const cep = digits(String(value));
  if (!/^\d{8}$/.test(cep)) return { state: 'erro' };
  if (!(await allowed('cep'))) return { state: 'limite' };
  try {
    const { served, city, state } = await getFreshDelivery(cep);
    return served ? { state: 'ok', city, uf: state } : { state: 'fora' };
  } catch (error) {
    logFailure('consulta_de_prazo', error);
    return { state: 'erro' };
  }
}

export type CheckoutResult =
  | { ok: true; orderId: string; paymentUrl: string | null }
  | { ok: false; error: Refusal | { reason: 'fechado' | 'limite' | 'dados' } };

export async function submitOrder(
  input: CheckoutInput,
): Promise<CheckoutResult> {
  if (!shopReady()) return { ok: false, error: { reason: 'fechado' } };
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: { reason: 'dados' } };
  if (!(await allowed('pedido')))
    return { ok: false, error: { reason: 'limite' } };
  const data = parsed.data;
  try {
    // Nome e tamanho guardados no pedido vêm do catálogo, não do navegador.
    const items = orderItemsFrom(data.lines, await getFreshCatalog());
    if ('missing' in items)
      return {
        ok: false,
        error: { reason: 'indisponivel', variantIds: items.missing },
      };
    const deps = orderDeps();
    const result = await placeOrder(deps, data, items.items);
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    const { order } = result;
    await grantAccess(order);
    after(() =>
      notifyCustomer(deps, order).catch((error) =>
        logFailure('email_do_pedido', error),
      ),
    );
    const payment = await openPayment(deps, order);
    return {
      ok: true,
      orderId: order.id,
      paymentUrl: payment.ok ? payment.url : null,
    };
  } catch (error) {
    logFailure('pedido_falhou', error);
    return { ok: false, error: { reason: 'sem_resposta' } };
  }
}

function orderItemsFrom(
  lines: z.output<typeof checkoutSchema>['lines'],
  products: CartProduct[],
): { items: OrderItem[] } | { missing: string[] } {
  const slugOf = (id: string) =>
    products.find((p) => p.variants.some((v) => v.id === id))?.slug ?? '';
  const { lines: found, gone } = matchCart(
    lines.map(({ variantId, quantity, price }) => ({
      variantId,
      quantity,
      seen: price,
      name: '',
      slug: slugOf(variantId),
    })),
    products,
  );
  if (gone.length) return { missing: gone.map((entry) => entry.variantId) };
  return {
    items: found.map(({ entry, product, variant }) => ({
      variantId: variant.id,
      slug: product.slug,
      name: product.name,
      detail: variantDetail(variant),
      quantity: entry.quantity,
      unitPrice: entry.seen,
    })),
  };
}

// ------------------------------------------------- ações na página do pedido

const idSchema = z.string().uuid();

/** Pedido aberto neste navegador, ou `null`. */
async function accessibleOrder(id: string) {
  if (!idSchema.safeParse(id).success) return null;
  const order = await orderDeps().db.order.findUnique({ where: { id } });
  return order && linkOpen(order) && (await hasAccess(order)) ? order : null;
}

export type OrderActionResult =
  { ok: true; url?: string } | { ok: false; message: string };

const TRY_AGAIN: OrderActionResult = {
  ok: false,
  message: 'Não deu certo agora. Tente de novo em instantes.',
};

export async function payOrder(id: string): Promise<OrderActionResult> {
  if (!shopReady() || !(await allowed('pagamento'))) return TRY_AGAIN;
  try {
    const order = await accessibleOrder(id);
    if (!order) return TRY_AGAIN;
    const payment = await openPayment(orderDeps(), order);
    if (payment.ok) return { ok: true, url: payment.url };
    return payment.reason === 'encerrado'
      ? {
          ok: false,
          message:
            'Este pedido não aceita mais pagamento. Atualize a página para ver o estado dele.',
        }
      : TRY_AGAIN;
  } catch (error) {
    logFailure('pagamento_nao_abriu', error);
    return TRY_AGAIN;
  }
}

export async function cancelMyOrder(id: string): Promise<OrderActionResult> {
  try {
    const order = await accessibleOrder(id);
    if (!order) return TRY_AGAIN;
    await cancelUnpaid(orderDeps(), order);
    return { ok: true };
  } catch (error) {
    logFailure('cancelamento_falhou', error);
    return TRY_AGAIN;
  }
}

export async function renewLink(id: string): Promise<OrderActionResult> {
  try {
    const order = await accessibleOrder(id);
    if (!order) return TRY_AGAIN;
    await grantAccess(await revokeLink(orderDeps(), order));
    return { ok: true };
  } catch (error) {
    logFailure('link_nao_trocado', error);
    return TRY_AGAIN;
  }
}

/** Troca o token do link por um cookie daquele pedido. */
export async function openTracking(
  token: string,
): Promise<{ orderId: string } | { error: 'invalido' | 'falhou' }> {
  if (!/^[\w-]{43}$/.test(String(token))) return { error: 'invalido' };
  try {
    const order = await orderByLink(orderDeps(), token);
    if (!order) return { error: 'invalido' };
    await grantAccess(order);
    return { orderId: order.id };
  } catch (error) {
    logFailure('acompanhamento_falhou', error);
    return { error: 'falhou' };
  }
}
