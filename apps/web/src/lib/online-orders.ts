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

export function formatCep(cep: string) {
  return /^\d{8}$/.test(cep) ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;
}
