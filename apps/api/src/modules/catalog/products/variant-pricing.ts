import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

// Fase 2 (decisão D3, ADR-0018): custo e preço são lidos POR VARIAÇÃO.
// - A linha sem canal é o preço da loja e a fonte do custo médio.
// - A linha com canal `site` só sobrepõe o preço de venda no site.
// Frasco e decant do mesmo produto têm custos e preços diferentes.

/** Filtro do histórico da loja (fonte do custo), para usar em `include`. */
export const LATEST_STORE_PRICE = {
  where: { channel: null, deletedAt: null },
  orderBy: { effectiveFrom: 'desc' as const },
  take: 1,
} satisfies Prisma.ProductVariant$pricesArgs;

/** Última linha do histórico da loja de uma variação. */
export function latestStorePrice(
  db: Db,
  companyId: string,
  productVariantId: string,
) {
  return db.productPrice.findFirst({
    where: { companyId, productVariantId, channel: null, deletedAt: null },
    orderBy: { effectiveFrom: 'desc' },
  });
}

/** Último preço próprio do site de uma variação, se houver. */
export function latestSitePrice(
  db: Db,
  companyId: string,
  productVariantId: string,
) {
  return db.productPrice.findFirst({
    where: { companyId, productVariantId, channel: 'site', deletedAt: null },
    orderBy: { effectiveFrom: 'desc' },
  });
}

/**
 * Custo atual (custo médio móvel) de uma variação: mesma fonte que a venda usa
 * para congelar o CMV.
 */
export async function currentUnitCost(
  db: Db,
  companyId: string,
  productVariantId: string,
): Promise<Prisma.Decimal> {
  const last = await latestStorePrice(db, companyId, productVariantId);
  return new Prisma.Decimal(last?.costPrice ?? 0);
}
