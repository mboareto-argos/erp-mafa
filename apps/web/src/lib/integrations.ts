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
