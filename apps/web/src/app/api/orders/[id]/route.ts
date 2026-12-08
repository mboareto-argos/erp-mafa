import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 3, PR-F: detalhe do pedido online para a tela Pedidos.
export async function GET(
  _request: Request,
  context: RouteContext<'/api/orders/[id]'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Pedido não encontrado.');
  return forward(
    `/orders/${id}`,
    undefined,
    'Não foi possível abrir o pedido.',
  );
}
