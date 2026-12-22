import { forward, isUuid, notFound } from '@/lib/api-proxy';

const ACTIONS = ['settle', 'confirm-refund'];

export async function POST(
  _request: Request,
  context: RouteContext<'/api/payment-gateway/payments/[id]/[action]'>,
) {
  const { id, action } = await context.params;
  if (!isUuid(id) || !ACTIONS.includes(action))
    return notFound('Pagamento não encontrado.');
  return forward(
    `/payment-gateway/payments/${id}/${action}`,
    { method: 'POST' },
    'Não foi possível salvar.',
  );
}
