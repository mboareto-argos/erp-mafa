import { forward, isUuid, notFound } from '@/lib/api-proxy';

export async function GET(
  _request: Request,
  context: RouteContext<'/api/payment-gateway/orders/[id]'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Pedido não encontrado.');
  return forward(
    `/payment-gateway/orders/${id}`,
    undefined,
    'Não foi possível carregar os pagamentos.',
  );
}
