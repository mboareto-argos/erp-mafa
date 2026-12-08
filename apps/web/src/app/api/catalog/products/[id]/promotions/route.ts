import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 3, PR-C (ADR-0018): criar promoção do site de uma variação.
export async function POST(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/promotions'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Produto não encontrado.');
  return forward(
    `/catalog/products/${id}/promotions`,
    {
      method: 'POST',
      body: JSON.stringify(await request.json().catch(() => ({}))),
    },
    'Não foi possível criar a promoção.',
  );
}
