import { forward } from '@/lib/api-proxy';

// Fase 2, PR-C (ADR-0009, item 4): publicar ou tirar o produto do site.
export async function PUT(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/channels/site'>,
) {
  const { id } = await context.params;
  return forward(
    `/catalog/products/${id}/channels/site`,
    { method: 'PUT', body: JSON.stringify(await request.json()) },
    'Não foi possível mudar a publicação no site.',
  );
}
