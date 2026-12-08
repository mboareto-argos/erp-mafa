import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 3, PR-C (ADR-0018): cancelar promoção (fica registrada, nunca apagada).
export async function POST(
  _request: Request,
  context: RouteContext<'/api/catalog/products/[id]/promotions/[promotionId]/cancel'>,
) {
  const { id, promotionId } = await context.params;
  if (!isUuid(id) || !isUuid(promotionId))
    return notFound('Promoção não encontrada.');
  return forward(
    `/catalog/products/${id}/promotions/${promotionId}/cancel`,
    { method: 'POST' },
    'Não foi possível cancelar a promoção.',
  );
}
