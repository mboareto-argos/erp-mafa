// Fase 3, PR-F: rótulos e próximas ações do pedido online (ADR-0012, item 6;
// ADR-0022, itens 6, 7 e 9). A regra de verdade é da API; aqui só decide o
// que mostrar.

export type OrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'payment_failed'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Aguardando pagamento',
  paid: 'Pago',
  payment_failed: 'Pagamento recusado',
  preparing: 'Em preparo',
  shipped: 'Enviado',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

// Filtros da lista, na ordem do trabalho do dia.
export const ORDER_FILTERS: Array<{
  value: OrderStatus | 'all';
  label: string;
}> = [
  { value: 'all', label: 'Todos' },
  { value: 'awaiting_payment', label: 'Aguardando pagamento' },
  { value: 'paid', label: 'Pagos' },
  { value: 'preparing', label: 'Em preparo' },
  { value: 'shipped', label: 'Enviados' },
  { value: 'delivered', label: 'Entregues' },
  { value: 'cancelled', label: 'Cancelados' },
];

export type OrderAction =
  | { kind: 'payment'; label: string }
  | {
      kind: 'status';
      status: 'preparing' | 'shipped' | 'delivered';
      label: string;
    }
  | { kind: 'cancel'; label: string };

export function orderActions(
  status: OrderStatus,
  options: { hasOnOrderItems?: boolean } = {},
): OrderAction[] {
  const cancel: OrderAction = { kind: 'cancel', label: 'Cancelar pedido' };
  const ship: OrderAction = {
    kind: 'status',
    status: 'shipped',
    label: 'Marcar como enviado',
  };
  switch (status) {
    case 'awaiting_payment':
    case 'payment_failed':
      return [{ kind: 'payment', label: 'Registrar pagamento' }, cancel];
    case 'paid':
      return [
        { kind: 'status', status: 'preparing', label: 'Iniciar preparo' },
        ...(options.hasOnOrderItems ? [] : [ship]),
        cancel,
      ];
    case 'preparing':
      return [...(options.hasOnOrderItems ? [] : [ship]), cancel];
    case 'shipped':
      return [
        { kind: 'status', status: 'delivered', label: 'Marcar como entregue' },
        cancel,
      ];
    default:
      return [];
  }
}

// Pagamento online pelo provedor (Fase 4, PR-D; ADR-0024).
export type GatewayPayment = {
  id: string;
  status:
    | 'pending'
    | 'approved'
    | 'refused'
    | 'expired'
    | 'refunded'
    | 'partially_refunded'
    | 'chargeback';
  method: 'pix' | 'credit_card' | null;
  installments: number | null;
  amount: string;
  paidAmount: string | null;
  feeAmount: string | null;
  feeEstimated: boolean;
  netAmount: string | null;
  divergence: string | null;
  lastError: string | null;
  createdAt: string;
  expiresAt: string | null;
  approvedAt: string | null;
  settledAt: string | null;
  refundNotifiedAt: string | null;
  awaitingSettlement: boolean;
  refundReview: 'none' | 'missing_in_erp' | 'missing_in_provider' | 'ok';
};

export type PaymentReviewItem = {
  id: string;
  orderId: string;
  orderNumber: number;
  paidAmount: string | null;
  divergence: string | null;
  refundReview: GatewayPayment['refundReview'];
};

const DIVERGENCE_REASONS: Record<string, string> = {
  amount_mismatch: 'o valor pago é diferente do valor do pedido',
  order_expired: 'o pagamento chegou depois do prazo da reserva',
  order_not_payable: 'o pedido já estava pago ou cancelado',
  invalid_fee: 'a taxa calculada é maior que o valor pago',
};

/** O que a equipe precisa fazer; `null` quando não há nada pendente. */
export function paymentReviewText(
  payment: Pick<
    GatewayPayment,
    'divergence' | 'refundReview' | 'refundNotifiedAt'
  >,
): string | null {
  if (payment.divergence && !payment.refundNotifiedAt)
    return `O pedido não foi confirmado porque ${DIVERGENCE_REASONS[payment.divergence] ?? 'houve uma diferença'}. Devolva o valor pelo app da InfinitePay.`;
  if (payment.refundReview === 'missing_in_erp')
    return 'A InfinitePay avisou um estorno que não está registrado no ERP. Cancele o pedido para registrar o reembolso.';
  if (payment.refundReview === 'missing_in_provider')
    return 'O reembolso está registrado no ERP. Faça o estorno pelo app da InfinitePay e confirme aqui.';
  return null;
}

/** A equipe confirma à mão o estorno feito no app. */
export const canConfirmRefund = (
  payment: Pick<
    GatewayPayment,
    'divergence' | 'refundReview' | 'refundNotifiedAt'
  >,
) =>
  !payment.refundNotifiedAt &&
  (Boolean(payment.divergence) ||
    payment.refundReview === 'missing_in_provider');

export function paymentStateLabel(
  payment: Pick<GatewayPayment, 'status' | 'divergence' | 'refundNotifiedAt'>,
) {
  if (payment.refundNotifiedAt) return 'Estornado';
  if (payment.divergence) return 'A conferir';
  switch (payment.status) {
    case 'pending':
      return 'Aguardando o cliente';
    case 'approved':
      return 'Aprovado';
    case 'expired':
      return 'Vencido';
    case 'refused':
      return 'Não concluído';
    case 'chargeback':
      return 'Contestado';
    default:
      return 'Estornado';
  }
}

export const paymentMethodLabel = (
  payment: Pick<GatewayPayment, 'method' | 'installments'>,
) =>
  payment.method === 'pix'
    ? 'Pix'
    : payment.method === 'credit_card'
      ? `Cartão em ${payment.installments ?? 1}x`
      : 'Link de pagamento';

export function formatCep(cep: string) {
  return /^\d{8}$/.test(cep) ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;
}
