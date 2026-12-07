import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 2, PR-D (ADR-0019, item 4): aprovar a ficha. A API só aceita o
// proprietário (approve_olfactory_profile).
export async function POST(
  _request: Request,
  context: RouteContext<'/api/catalog/products/[id]/olfactory-profile/approve'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Produto não encontrado.');
  return forward(
    `/catalog/products/${id}/olfactory-profile/approve`,
    { method: 'POST' },
    'Não foi possível aprovar a ficha.',
  );
}
