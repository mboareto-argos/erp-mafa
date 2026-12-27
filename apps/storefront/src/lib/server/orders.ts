import 'server-only';
import type { StorefrontOrder } from '@erp-mafa/storefront-contracts';
import type {
  Order,
  OrderStatus,
  PrismaClient,
} from '@/generated/prisma/client';
import {
  orderItemSchema,
  type CheckoutData,
  type OrderItem,
} from '@/lib/order';
import type { EmailSender } from './email';
import {
  cancelOrder,
  checkPayment,
  createOrder,
  ErpApiError,
  fetchOrder,
  startPayment,
  type ErpApiConfig,
} from './erp-api';
import {
  LINK_DAYS_AFTER_CLOSE,
  linkOpen,
  linkTokenHash,
  trackingUrl,
} from './order-access';
import { emailKind, orderEmail } from './order-email';
import { envLimit } from './rate-limit';
import { sha256, sign, signedUuid } from './secret';

// Pedido no site (ADR-0025). O estado vem sempre do ERP; nome, contato,
// endereço, CPF e mensagem do cartão só passam por aqui, sem ficar.
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** Pedido sem resposta do ERP conta no limite pelo tempo de uma reserva. */
const RESERVATION = 30 * MINUTE;

export type OrderDeps = {
  db: PrismaClient;
  erp: ErpApiConfig;
  /** `null`: envio de e-mail não configurado. */
  email: EmailSender | null;
  site: URL;
  onFailure: (event: string, error: unknown) => void;
  fetchImpl?: typeof fetch;
};

export type Refusal =
  | { reason: 'preco_mudou' | 'tentativa_encerrada' | 'muitos_pedidos' }
  | { reason: 'indisponivel'; variantIds: string[] }
  | { reason: 'limite_por_item'; variantIds: string[] }
  | { reason: 'cep_nao_atendido' | 'cpf_invalido' }
  | { reason: 'sem_resposta' };
export type PlaceResult =
  { ok: true; order: Order } | { ok: false; error: Refusal };

const UNPAID: OrderStatus[] = ['awaiting_payment', 'payment_failed'];
export const isUnpaid = (status: OrderStatus) => UNPAID.includes(status);

export const orderItems = (order: Pick<Order, 'items'>) =>
  orderItemSchema.array().parse(order.items);

// ------------------------------------------------------------------ criação

export async function placeOrder(
  deps: OrderDeps,
  input: CheckoutData,
  items: OrderItem[],
  now = Date.now(),
): Promise<PlaceResult> {
  // O id nasce da tentativa e do conteúdo: repetir o mesmo envio cai no mesmo
  // pedido, e mudar qualquer dado cria outro.
  const id = signedUuid('pedido', JSON.stringify(input));
  const existing = await deps.db.order.findUnique({ where: { id } });
  if (existing?.status === 'cancelled')
    return { ok: false, error: { reason: 'tentativa_encerrada' } };
  if (existing?.number) return { ok: true, order: existing };

  if (!existing && !(await openOrder(deps, id, input, items, now)))
    return { ok: false, error: { reason: 'muitos_pedidos' } };

  const startedAt = new Date();
  let created: StorefrontOrder;
  try {
    created = await createOrder(
      deps.erp,
      {
        externalReference: id,
        customer: { ...input.customer, cpf: input.customer.cpf || undefined },
        shippingAddress: {
          ...input.address,
          complement: input.address.complement || undefined,
        },
        items: input.lines.map(({ variantId, quantity, price }) => ({
          productVariantId: variantId,
          quantity,
          unitPrice: price,
        })),
        ...(input.gift
          ? { gift: { message: input.gift.message || undefined } }
          : {}),
        marketingConsent: input.marketingConsent,
      },
      { fetchImpl: deps.fetchImpl },
    ).catch((error: unknown) => recoverExisting(deps, id, error));
  } catch (error) {
    const refusal = refusalOf(error, input);
    if (refusal.reason === 'sem_resposta')
      // Pode ter chegado ao ERP: a linha fica, e o mesmo envio a retoma.
      deps.onFailure('pedido_sem_resposta', error);
    else await deps.db.order.deleteMany({ where: { id, status: 'creating' } });
    return { ok: false, error: refusal };
  }
  return { ok: true, order: await applyErpOrder(deps, id, created, startedAt) };
}

/** Grava o pedido se o e-mail ainda pode ter mais um não pago (D42). */
async function openOrder(
  deps: OrderDeps,
  id: string,
  input: CheckoutData,
  items: OrderItem[],
  now: number,
) {
  const { email } = input.customer;
  const max = envLimit('LIMIT_UNPAID_PER_EMAIL', 3);
  const total = items
    .reduce((sum, item) => sum + toCents(item.unitPrice) * item.quantity, 0)
    .toString()
    .padStart(3, '0')
    .replace(/(\d{2})$/, '.$1');
  const unpaid = {
    email,
    id: { not: id },
    OR: [
      { status: { in: UNPAID }, expiresAt: { gt: new Date(now) } },
      {
        status: 'creating' as const,
        createdAt: { gt: new Date(now - RESERVATION) },
      },
    ],
  };
  const tryOpen = () =>
    deps.db.$transaction(async (tx) => {
      // Um por vez para cada e-mail: dois envios juntos não furam o limite.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 0))`;
      if ((await tx.order.count({ where: unpaid })) >= max) return false;
      await tx.order.createMany({
        data: [
          {
            id,
            email,
            items,
            total,
            linkTokenHash: linkTokenHash({ id, linkVersion: 1 }),
          },
        ],
        skipDuplicates: true,
      });
      return true;
    });
  if (await tryOpen()) return true;
  // Antes de recusar, confere no ERP se algum já foi pago ou cancelado.
  const pending = await deps.db.order.findMany({
    where: { ...unpaid, number: { not: null } },
    take: max,
  });
  await Promise.all(
    pending.map((order) =>
      syncOrder(deps, order.id, order.number!).catch((error) =>
        deps.onFailure('pedido_desatualizado', error),
      ),
    ),
  );
  return tryOpen();
}

const toCents = (price: string) => {
  const [whole, fraction = ''] = price.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
};

/** O pedido já existia no ERP: busca o número dele em vez de falhar. */
async function recoverExisting(deps: OrderDeps, id: string, error: unknown) {
  if (
    !(error instanceof ErpApiError) ||
    error.code !== 'ORDER_ALREADY_EXISTS' ||
    typeof error.details.number !== 'number'
  )
    throw error;
  const order = await fetchOrder(deps.erp, error.details.number, {
    fetchImpl: deps.fetchImpl,
  });
  if (order.externalReference !== id) throw error;
  return order;
}

function refusalOf(error: unknown, input: CheckoutData): Refusal {
  if (!(error instanceof ErpApiError)) return { reason: 'sem_resposta' };
  const { code, details } = error;
  const known = new Set(input.lines.map((line) => line.variantId));
  const variantIds = [details.productVariantIds, details.productVariantId]
    .flat()
    .filter((id): id is string => typeof id === 'string' && known.has(id));
  switch (code) {
    case 'PRICE_CHANGED':
      return { reason: 'preco_mudou' };
    case 'VARIANT_UNAVAILABLE':
    case 'OUT_OF_STOCK':
      return { reason: 'indisponivel', variantIds };
    case 'ORDER_LIMIT_EXCEEDED':
      return { reason: 'limite_por_item', variantIds };
    case 'DELIVERY_AREA_NOT_SERVED':
      return { reason: 'cep_nao_atendido' };
    case 'INVALID_CPF':
      return { reason: 'cpf_invalido' };
    default:
      return { reason: 'sem_resposta' };
  }
}

// ------------------------------------------------------------------- estado

/** Lê o pedido no ERP e grava o que ele responder (ADR-0025, item 28). */
export async function syncOrder(deps: OrderDeps, id: string, number: number) {
  const startedAt = new Date();
  const erpOrder = await fetchOrder(deps.erp, number, {
    fetchImpl: deps.fetchImpl,
  });
  return {
    order: await applyErpOrder(deps, id, erpOrder, startedAt),
    erpOrder,
  };
}

const date = (value: string | null) => (value ? new Date(value) : null);

async function applyErpOrder(
  deps: OrderDeps,
  id: string,
  source: StorefrontOrder,
  startedAt: Date,
): Promise<Order> {
  if (source.externalReference !== id)
    throw new Error('O ERP respondeu outro pedido.');
  // Só vale a consulta mais recente: uma resposta atrasada não volta o estado.
  await deps.db.order.updateMany({
    where: {
      id,
      OR: [{ syncedAt: null }, { syncedAt: { lte: startedAt } }],
    },
    data: {
      number: source.number,
      status: source.status,
      total: source.total,
      expiresAt: date(source.expiresAt),
      paidAt: date(source.paidAt),
      shippedAt: date(source.shippedAt),
      deliveredAt: date(source.deliveredAt),
      cancelledAt: date(source.cancelledAt),
      syncedAt: startedAt,
      ...(isUnpaid(source.status) ? {} : { underReview: false }),
    },
  });
  return deps.db.order.findUniqueOrThrow({ where: { id } });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Aviso `order.status_changed`: só um sinal para consultar o ERP. */
export async function orderNotified(
  deps: OrderDeps,
  signal: { externalReference: string; number: number },
) {
  const { externalReference: id, number } = signal;
  const known = UUID.test(id)
    ? await deps.db.order.findUnique({ where: { id } })
    : null;
  // Pedido criado por outro caminho da mesma credencial: nada a fazer.
  if (!known) return;
  const { order } = await syncOrder(deps, id, number);
  // Sem resposta na criação e já cancelado: o cliente nunca soube dele.
  if (known.status === 'creating' && order.status === 'cancelled') return;
  await notifyCustomer(deps, order);
}

// ------------------------------------------------------------------- e-mail

/** Depois disso, a chave de repetição do provedor já não vale (24 h). */
const EMAIL_RETRY = 23 * 60 * MINUTE;

/** Envia o e-mail do estado atual, no máximo uma vez. Falha vira erro, para o
 * aviso do ERP ser repetido. */
export async function notifyCustomer(
  deps: OrderDeps,
  order: Order,
  now = Date.now(),
) {
  const kind = emailKind(order.status);
  if (!deps.email || !kind || !order.email || !order.number) return;
  const key = { orderId: order.id, kind };
  const { count } = await deps.db.orderEmail.createMany({
    data: [key],
    skipDuplicates: true,
  });
  if (count === 0) {
    const row = await deps.db.orderEmail.findUniqueOrThrow({
      where: { orderId_kind: key },
    });
    if (row.sentAt || row.firstTry.getTime() < now - EMAIL_RETRY) return;
    const claimed = await deps.db.orderEmail.updateMany({
      where: {
        ...key,
        sentAt: null,
        claimedAt: { lt: new Date(now - MINUTE) },
      },
      data: { claimedAt: new Date(now), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) throw new Error('E-mail do pedido em envio.');
  }
  const message = orderEmail(
    kind,
    {
      number: order.number,
      items: orderItems(order),
      total: order.total.toString(),
      expiresAt: order.expiresAt,
      paidAt: order.paidAt,
    },
    trackingUrl(order, deps.site),
  );
  await deps.email.send({
    ...message,
    to: order.email,
    idempotencyKey: `${kind}/${order.id}/${order.linkVersion}`,
  });
  await deps.db.orderEmail.update({
    where: { orderId_kind: key },
    data: { sentAt: new Date() },
  });
}

// ---------------------------------------------------------------- pagamento

export type PaymentStart =
  { ok: true; url: string } | { ok: false; reason: 'encerrado' | 'falhou' };

export async function openPayment(
  deps: OrderDeps,
  order: Order,
): Promise<PaymentStart> {
  if (!order.number || !isUnpaid(order.status))
    return { ok: false, reason: 'encerrado' };
  try {
    const token = await returnToken(deps, order.id);
    const charge = await startPayment(
      deps.erp,
      order.number,
      new URL(`/pagamento/volta/${token}`, deps.site).toString(),
      { fetchImpl: deps.fetchImpl },
    );
    if (new URL(charge.checkoutUrl).protocol !== 'https:')
      throw new Error('Endereço de pagamento sem https.');
    return { ok: true, url: charge.checkoutUrl };
  } catch (error) {
    if (error instanceof ErpApiError && error.status === 409)
      return { ok: false, reason: 'encerrado' };
    deps.onFailure('pagamento_nao_abriu', error);
    return { ok: false, reason: 'falhou' };
  }
}

// O ERP reaproveita a cobrança em aberto, com a volta que ela já tinha. Por
// isso a volta só muda depois de usada, e as antigas continuam reconhecidas.
async function returnToken(deps: OrderDeps, orderId: string) {
  const last = await deps.db.paymentReturn.findFirst({
    where: { orderId },
    orderBy: { sequence: 'desc' },
  });
  const sequence = !last ? 1 : last.usedAt ? last.sequence + 1 : last.sequence;
  const token = sign('volta', `${orderId}.${sequence}`);
  await deps.db.paymentReturn.createMany({
    data: [{ tokenHash: sha256(token), orderId, sequence }],
    skipDuplicates: true,
  });
  return token;
}

/** Volta do cliente. `firstUse`: só a primeira volta abre o pedido. */
export async function paymentReturned(
  deps: OrderDeps,
  token: string,
  refs: { orderNsu: string; slug: string; transactionNsu: string } | null,
) {
  const tokenHash = sha256(token);
  const row = await deps.db.paymentReturn.findUnique({
    where: { tokenHash },
    include: { order: true },
  });
  if (!row?.order.number) return null;
  const used = await deps.db.paymentReturn.updateMany({
    where: { tokenHash, usedAt: null },
    data: { usedAt: new Date() },
  });
  let { order } = row;
  try {
    if (refs) {
      const { payment } = await checkPayment(deps.erp, row.order.number, refs, {
        fetchImpl: deps.fetchImpl,
      });
      await deps.db.order.update({
        where: { id: order.id },
        data: {
          returnedAt: new Date(),
          underReview: payment === 'under_review',
        },
      });
    }
    order = (await syncOrder(deps, order.id, row.order.number)).order;
  } catch (error) {
    // Os parâmetros da URL não provam nada: sem o ERP, o estado não muda.
    deps.onFailure('volta_sem_conferencia', error);
  }
  return { order, firstUse: used.count === 1 };
}

// ----------------------------------------------------- acesso e manutenção

export async function orderByLink(deps: Pick<OrderDeps, 'db'>, token: string) {
  const order = await deps.db.order.findUnique({
    where: { linkTokenHash: sha256(token) },
  });
  return order && linkOpen(order) ? order : null;
}

/** O link antigo deixa de abrir, e os acessos feitos por ele também. */
export function revokeLink(deps: Pick<OrderDeps, 'db'>, order: Order) {
  const next = { id: order.id, linkVersion: order.linkVersion + 1 };
  return deps.db.order.update({
    where: { id: order.id, linkVersion: order.linkVersion },
    data: {
      linkVersion: next.linkVersion,
      linkTokenHash: linkTokenHash(next),
    },
  });
}

export async function cancelUnpaid(deps: OrderDeps, order: Order) {
  if (!order.number || !isUnpaid(order.status)) return order;
  const startedAt = new Date();
  const cancelled = await cancelOrder(deps.erp, order.number, {
    fetchImpl: deps.fetchImpl,
  });
  return applyErpOrder(deps, order.id, cancelled, startedAt);
}

/** Apaga o e-mail quando o link vence e o rastro de pedidos que não nasceram
 * (ADR-0025, item 18). */
export async function purgePersonalData(
  db: Pick<PrismaClient, 'order'>,
  now = Date.now(),
) {
  const limit = new Date(now - LINK_DAYS_AFTER_CLOSE * DAY);
  await db.order.updateMany({
    where: {
      email: { not: null },
      OR: [{ deliveredAt: { lt: limit } }, { cancelledAt: { lt: limit } }],
    },
    data: { email: null },
  });
  await db.order.deleteMany({
    where: { status: 'creating', createdAt: { lt: new Date(now - DAY) } },
  });
}
