import { forward } from '@/lib/api-proxy';

// Fase 2, PR-C (ADR-0009, item 4): mostrar ou esconder a variação no site.
export async function PUT(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/variants/[variantId]/channels/site'>,
) {
  const { id, variantId } = await context.params;
  return forward(
    `/catalog/products/${id}/variants/${variantId}/channels/site`,
    { method: 'PUT', body: JSON.stringify(await request.json()) },
    'Não foi possível mudar a variação no site.',
  );
}
