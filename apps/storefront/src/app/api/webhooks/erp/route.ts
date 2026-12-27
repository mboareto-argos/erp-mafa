import { revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import {
  WEBHOOK_SECRET_PATTERN,
  type WebhookEvent,
} from '@erp-mafa/storefront-contracts';
import { CATALOG_TAG } from '@/lib/server/catalog';
import { logFailure } from '@/lib/server/log';
import { orderNotified, purgePersonalData } from '@/lib/server/orders';
import { orderDeps } from '@/lib/server/shop';
import { receiveWebhook } from '@/lib/server/webhook';

const MAX_BODY_BYTES = 64 * 1024;

// O efeito só pede uma nova leitura: nada do aviso é tratado como dado.
async function applyEvent(event: WebhookEvent) {
  switch (event.type) {
    case 'catalog.updated':
      // expire 0: a próxima visita já busca o preço novo no ERP.
      revalidateTag(CATALOG_TAG, { expire: 0 });
      return;
    case 'order.status_changed':
      await orderNotified(orderDeps(), event.data);
      await purgePersonalData(orderDeps().db);
      return;
  }
}

const reply = (status: number, resultado: string) =>
  NextResponse.json(
    { resultado },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );

// POST /api/webhooks/erp: avisos assinados do ERP (ADR-0013, ADR-0025).
export async function POST(request: Request) {
  const secret = process.env.ERP_WEBHOOK_SECRET ?? '';
  if (
    !WEBHOOK_SECRET_PATTERN.test(secret) ||
    !process.env.STOREFRONT_DATABASE_URL
  ) {
    logFailure('aviso_nao_configurado', 'Falta o segredo ou o banco do site.');
    return reply(503, 'nao_configurado');
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES)
    return reply(413, 'grande_demais');

  const [{ prisma }, { prismaInbox }] = await Promise.all([
    import('@/lib/server/db'),
    import('@/lib/server/webhook-inbox'),
  ]);
  const result = await receiveWebhook({
    headers: request.headers,
    rawBody: await request.text(),
    secret,
    inbox: prismaInbox(prisma),
    effect: applyEvent,
    onFailure: (error) => logFailure('aviso_falhou', error),
  });
  if (result.status !== 200) logFailure('aviso_recusado', result.resultado);
  return reply(result.status, result.resultado);
}
