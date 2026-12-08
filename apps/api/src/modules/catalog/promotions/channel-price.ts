import { Prisma } from '@prisma/client';

// Fase 3, PR-C (ADR-0018): preço final do site e preço de referência.
// Funções puras sobre o histórico, para o mesmo cálculo valer no canal, no
// ERP e, no PR-D, no pedido.

export type PriceRow = {
  channel: 'site' | null;
  salePrice: Prisma.Decimal;
  effectiveFrom: Date;
  deletedAt: Date | null;
};

export type PromotionRow = {
  promoPrice: Prisma.Decimal;
  startsAt: Date;
  endsAt: Date;
  cancelledAt: Date | null;
};

export const REFERENCE_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const activeAt = (row: PriceRow, at: Date) =>
  row.effectiveFrom <= at && (!row.deletedAt || row.deletedAt > at);

function latest(rows: PriceRow[], channel: 'site' | null, at: Date) {
  let found: PriceRow | undefined;
  for (const row of rows)
    if (
      row.channel === channel &&
      activeAt(row, at) &&
      (!found || row.effectiveFrom > found.effectiveFrom)
    )
      found = row;
  return found;
}

/** Preço do canal site num instante, sem promoção: o próprio do site ou o da loja. */
export function sitePriceAt(rows: PriceRow[], at: Date): Prisma.Decimal | null {
  return (
    (latest(rows, 'site', at) ?? latest(rows, null, at))?.salePrice ?? null
  );
}

/** Fim efetivo de uma promoção: o fim marcado ou o cancelamento, o que vier antes. */
function effectiveEnd(promotion: PromotionRow) {
  return promotion.cancelledAt && promotion.cancelledAt < promotion.endsAt
    ? promotion.cancelledAt
    : promotion.endsAt;
}

/** Promoção válida no instante (não cancelada antes dele). */
export function activePromotion<T extends PromotionRow>(
  promotions: T[],
  at: Date,
): T | null {
  return (
    promotions.find(
      (promotion) => promotion.startsAt <= at && effectiveEnd(promotion) > at,
    ) ?? null
  );
}

/**
 * Preço de referência de uma promoção (ADR-0018, item 3): o menor preço
 * praticado no site nos 30 dias antes do início, incluindo promoções
 * anteriores. Sem 30 dias de histórico, não há referência.
 */
export function referencePrice(
  rows: PriceRow[],
  promotions: PromotionRow[],
  start: Date,
): Prisma.Decimal | null {
  const windowStart = new Date(
    start.getTime() - REFERENCE_WINDOW_DAYS * DAY_MS,
  );
  const hasHistory = rows.some((row) => row.effectiveFrom <= windowStart);
  if (!hasHistory) return null;

  // O preço do canal só muda nos instantes em que uma linha começa ou é
  // tirada; basta olhar esses instantes dentro da janela.
  const instants = [windowStart];
  for (const row of rows)
    for (const moment of [row.effectiveFrom, row.deletedAt])
      if (moment && moment > windowStart && moment < start)
        instants.push(moment);

  let lowest: Prisma.Decimal | null = null;
  const consider = (price: Prisma.Decimal | null) => {
    if (price && (!lowest || price.lessThan(lowest))) lowest = price;
  };
  for (const moment of instants) consider(sitePriceAt(rows, moment));
  // Promoção praticada na janela: começou antes do início desta, terminou
  // depois do começo da janela e não foi cancelada antes de começar.
  for (const promotion of promotions) {
    const end = effectiveEnd(promotion);
    if (
      promotion.startsAt < start &&
      end > windowStart &&
      end > promotion.startsAt
    )
      consider(promotion.promoPrice);
  }
  return lowest;
}

export type FinalSitePrice = {
  price: Prisma.Decimal;
  /** Só durante promoção válida e quando a referência é maior que o preço. */
  referencePrice: Prisma.Decimal | null;
  promotionEndsAt: Date | null;
};

/** Preço final do site num instante, com a promoção válida e a referência. */
export function finalSitePrice(
  rows: PriceRow[],
  promotions: PromotionRow[],
  at: Date,
): FinalSitePrice | null {
  const base = sitePriceAt(rows, at);
  const promotion = activePromotion(promotions, at);
  if (!promotion)
    return base
      ? { price: base, referencePrice: null, promotionEndsAt: null }
      : null;
  const reference = referencePrice(
    rows,
    promotions.filter((other) => other !== promotion),
    promotion.startsAt,
  );
  return {
    price: promotion.promoPrice,
    // Sem desconto real, o site não mostra "de/por".
    referencePrice:
      reference && reference.greaterThan(promotion.promoPrice)
        ? reference
        : null,
    promotionEndsAt: effectiveEnd(promotion),
  };
}
