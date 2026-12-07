import { forward } from '@/lib/api-proxy';

// Fase 2, PR-C: nova ordem das fotos (a primeira vira a foto principal).
export async function PUT(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/images/order'>,
) {
  const { id } = await context.params;
  return forward(
    `/catalog/products/${id}/images/order`,
    { method: 'PUT', body: JSON.stringify(await request.json()) },
    'Não foi possível mudar a ordem das fotos.',
  );
}
