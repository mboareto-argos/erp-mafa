import 'server-only';
import { headers } from 'next/headers';
import type { PrismaClient } from '@/generated/prisma/client';
import { sign } from './secret';

// Limites por janela fixa, no banco do site: o Vercel roda várias instâncias
// (ADR-0025, itens 22 e 23).
const HOUR = 60 * 60 * 1000;

const LIMITS = {
  pedido: { env: 'LIMIT_ORDERS_PER_IP_HOUR', max: 20 },
  pagamento: { env: 'LIMIT_PAYMENTS_PER_IP_HOUR', max: 40 },
  sacola: { env: 'LIMIT_CART_PER_IP_HOUR', max: 200 },
  cep: { env: 'LIMIT_CEP_PER_IP_HOUR', max: 60 },
} as const;
export type LimitedAction = keyof typeof LIMITS;

export function envLimit(name: string, fallback: number, env = process.env) {
  const value = Number(env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** `true` enquanto o IP está dentro do limite da ação. */
export async function withinLimit(
  db: Pick<PrismaClient, '$queryRaw' | 'rateLimit'>,
  action: LimitedAction,
  ip: string,
  now = Date.now(),
): Promise<boolean> {
  const window = Math.floor(now / HOUR);
  const key = sign('limite', `${action}|${ip}|${window}`);
  const expiresAt = new Date((window + 1) * HOUR);
  const [row] = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (key, count, expires_at)
    VALUES (${key}, 1, ${expiresAt})
    ON CONFLICT (key) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count`;
  // A primeira visita de cada janela limpa as janelas passadas.
  if (row.count === 1)
    await db.rateLimit.deleteMany({
      where: { expiresAt: { lt: new Date(now) } },
    });
  const { env, max } = LIMITS[action];
  return row.count <= envLimit(env, max);
}

/** IP do visitante. No Vercel, a borda escreve estes cabeçalhos. */
export async function visitorIp() {
  const list = await headers();
  return (
    list.get('x-real-ip') ??
    list.get('x-forwarded-for')?.split(',')[0].trim() ??
    'desconhecido'
  );
}
