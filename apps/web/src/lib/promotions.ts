// Fase 3, PR-C: promoção do site por variação (ADR-0018, itens 2 e 3).
export type PromotionStatus = 'agendada' | 'ativa' | 'encerrada' | 'cancelada';

export type Promotion = {
  id: string;
  productVariantId: string;
  promoPrice: string;
  referencePrice: string | null;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  status: PromotionStatus;
};

export const PROMOTION_STATUS_LABEL: Record<PromotionStatus, string> = {
  agendada: 'Agendada',
  ativa: 'Ativa',
  encerrada: 'Encerrada',
  cancelada: 'Cancelada',
};

// O campo datetime-local vem no horário do aparelho, sem fuso; o backend
// recebe ISO em UTC. Valor vazio ou inválido segue vazio para o backend
// responder com o erro do campo.
export function localInputToIso(value: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}
