// Credenciais de canal (ADR-0008). Os escopos espelham os do pacote
// @erp-mafa/storefront-contracts; aqui só os rótulos da tela.
export const INTEGRATION_SCOPES = [
  { id: 'catalog:read', label: 'Ler catálogo' },
  { id: 'orders:read', label: 'Consultar pedidos' },
  { id: 'orders:write', label: 'Criar pedidos' },
  { id: 'payments:write', label: 'Registrar pagamentos' },
] as const;

export type IntegrationClient = {
  id: string;
  name: string;
  channel: 'site';
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
};

export const scopeLabel = (scope: string) =>
  INTEGRATION_SCOPES.find((item) => item.id === scope)?.label ?? scope;

// Fase 3, PR-H (ADR-0013; ADR-0023): endereço do webhook na credencial e
// eventos enviados ao site.
export type IntegrationClientWithWebhook = IntegrationClient & {
  webhookUrl: string | null;
  webhookUpdatedAt: string | null;
};

export type OutboxEventStatus =
  'pending' | 'delivered' | 'failed' | 'discarded';

export type OutboxEvent = {
  id: string;
  type: string;
  version: number;
  payload: Record<string, unknown>;
  status: OutboxEventStatus;
  attempts: number;
  nextAttemptAt: string;
  lastAttemptAt: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  createdAt: string;
  integrationClient: { id: string; name: string; prefix: string };
};

export type OutboxEventPage = {
  items: OutboxEvent[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<OutboxEventStatus, number>;
};

export const EVENT_STATUS_FILTERS: Array<{
  id: OutboxEventStatus;
  label: string;
}> = [
  { id: 'failed', label: 'Falhos' },
  { id: 'pending', label: 'Na fila' },
  { id: 'delivered', label: 'Entregues' },
  { id: 'discarded', label: 'Descartados' },
];

export const eventStatusLabel = (status: OutboxEventStatus) =>
  ({
    failed: 'Falhou',
    pending: 'Na fila',
    delivered: 'Entregue',
    discarded: 'Descartado',
  })[status];

const ORDER_STATUS_TEXT: Record<string, string> = {
  awaiting_payment: 'aguardando pagamento',
  paid: 'pago',
  payment_failed: 'pagamento recusado',
  preparing: 'em preparo',
  shipped: 'enviado',
  delivered: 'entregue',
  cancelled: 'cancelado',
};

/** Resumo do evento em português, só com o que o payload traz. */
export function eventSummary(event: Pick<OutboxEvent, 'type' | 'payload'>) {
  const data = event.payload;
  if (event.type === 'order.status_changed') {
    const status = ORDER_STATUS_TEXT[String(data.status)] ?? data.status;
    return `Pedido #${String(data.number)}: ${String(status)}`;
  }
  if (event.type === 'catalog.updated')
    return `Catálogo: ${String(data.slug ?? data.productId)}`;
  return event.type;
}
