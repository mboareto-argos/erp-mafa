// Prazo em dias úteis (segunda a sexta) no fuso da loja. Feriados não entram
// nesta fase: o prazo é um alerta para a equipe, não uma regra de bloqueio.
const SAO_PAULO_OFFSET_MS = -3 * 60 * 60 * 1000;
const DAY = 86_400_000;

// D19: encomenda com prazo máximo de 15 dias úteis a partir do pagamento.
export const BACKORDER_MAX_BUSINESS_DAYS = 15;

/**
 * Prazo informado ao cliente, em dias úteis após o pagamento: o da empresa;
 * com encomenda, o máximo vai a 15, ou ao da empresa se ele for maior.
 */
export function deliveryWindow(
  company: { deliveryMinDays: number; deliveryMaxDays: number },
  onOrder: boolean,
) {
  return {
    minBusinessDays: company.deliveryMinDays,
    maxBusinessDays: onOrder
      ? Math.max(company.deliveryMaxDays, BACKORDER_MAX_BUSINESS_DAYS)
      : company.deliveryMaxDays,
  };
}

/** Fim do dia (horário de São Paulo) do n-ésimo dia útil depois de `from`. */
export function businessDeadline(from: Date, businessDays: number) {
  const local = new Date(from.getTime() + SAO_PAULO_OFFSET_MS);
  let day = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  let remaining = businessDays;
  while (remaining > 0) {
    day += DAY;
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6) remaining -= 1;
  }
  return new Date(day + DAY - 1 - SAO_PAULO_OFFSET_MS);
}
