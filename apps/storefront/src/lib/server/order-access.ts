import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { sha256, sign } from './secret';

// Link de acompanhamento e cookie de acesso (ADR-0025, itens 9 a 14).
const DAY = 24 * 60 * 60 * 1000;
export const LINK_DAYS_AFTER_CLOSE = 90;
const COOKIE_DAYS = 30;
const COOKIE = 'mafa_pedido';

type Versioned = { id: string; linkVersion: number };

/** O token não é guardado: o servidor o refaz para cada e-mail. */
export const linkToken = ({ id, linkVersion }: Versioned) =>
  sign('link', `${id}.${linkVersion}`);
export const linkTokenHash = (order: Versioned) => sha256(linkToken(order));

/** O token vai depois do `#`: o navegador não o envia ao servidor, então ele
 * não aparece no log de acesso. */
export const trackingUrl = (order: Versioned, base: URL) =>
  new URL(`/acompanhar#${linkToken(order)}`, base).toString();

/** O link vale até 90 dias depois da entrega ou do cancelamento. */
export function linkOpen(
  order: { deliveredAt: Date | null; cancelledAt: Date | null },
  now = Date.now(),
) {
  const closed = order.deliveredAt ?? order.cancelledAt;
  return !closed || now < closed.getTime() + LINK_DAYS_AFTER_CLOSE * DAY;
}

const accessSignature = (order: Versioned, expires: number) =>
  sign('acesso', `${order.id}.${order.linkVersion}.${expires}`);

export function accessValue(order: Versioned, now = Date.now()) {
  const expires = now + COOKIE_DAYS * DAY;
  return `${expires}.${accessSignature(order, expires)}`;
}

export function validAccess(
  order: Versioned,
  value: string | undefined,
  now = Date.now(),
) {
  const [, expires, signature] = /^(\d+)\.([\w-]+)$/.exec(value ?? '') ?? [];
  if (!expires || Number(expires) < now) return false;
  const expected = Buffer.from(accessSignature(order, Number(expires)));
  const received = Buffer.from(signature);
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}

/** Cookie só daquele pedido: o caminho limita onde o navegador o envia. */
export const accessCookie = (order: Versioned) => ({
  name: COOKIE,
  value: accessValue(order),
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: `/pedido/${order.id}`,
  maxAge: (COOKIE_DAYS * DAY) / 1000,
});

export const grantAccess = async (order: Versioned) =>
  void (await cookies()).set(accessCookie(order));

export const hasAccess = async (order: Versioned) =>
  validAccess(order, (await cookies()).get(COOKIE)?.value);
