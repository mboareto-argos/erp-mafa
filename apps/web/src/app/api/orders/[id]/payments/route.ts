import { forward, isUuid, notFound } from '@/lib/api-proxy';

export async function POST(
  request: Request,
  context: RouteContext<'/api/orders/[id]/payments'>,
) {
  const { id } = await context.params;
  if (!isUuid(id)) return notFound('Pedido não encontrado.');
  return forward(
    `/orders/${id}/payments`,
    {
      method: 'POST',
      headers: {
        'Idempotency-Key': request.headers.get('Idempotency-Key') ?? '',
      },
      body: JSON.stringify(await request.json()),
    },
    'Não foi possível registrar o pagamento.',
  );
}
