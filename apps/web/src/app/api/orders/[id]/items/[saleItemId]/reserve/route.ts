import { forward, isUuid, notFound } from '@/lib/api-proxy';

export async function POST(
  request: Request,
  context: RouteContext<'/api/orders/[id]/items/[saleItemId]/reserve'>,
) {
  const { id, saleItemId } = await context.params;
  if (!isUuid(id) || !isUuid(saleItemId))
    return notFound('Pedido não encontrado.');
  return forward(
    `/orders/${id}/items/${saleItemId}/reserve`,
    {
      method: 'POST',
      headers: {
        'Idempotency-Key': request.headers.get('Idempotency-Key') ?? '',
      },
      body: JSON.stringify(await request.json()),
    },
    'Não foi possível reservar do estoque.',
  );
}
