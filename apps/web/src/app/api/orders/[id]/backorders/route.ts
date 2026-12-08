import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 3, PR-G: compras abertas e estoque livre para os itens por encomenda.
export async function GET(
  _request: Request,
  context: RouteContext<'/api/orders/[id]/backorders'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Pedido não encontrado.');
  return forward(
    `/orders/${id}/backorders`,
    undefined,
    'Não foi possível carregar as compras.',
  );
}
