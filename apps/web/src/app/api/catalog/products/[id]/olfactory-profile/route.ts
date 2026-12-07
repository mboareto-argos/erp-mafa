import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 2, PR-D: salvar a ficha olfativa inteira (volta para revisão).
export async function PUT(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/olfactory-profile'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Produto não encontrado.');
  return forward(
    `/catalog/products/${id}/olfactory-profile`,
    { method: 'PUT', body: JSON.stringify(await request.json()) },
    'Não foi possível salvar a ficha.',
  );
}
