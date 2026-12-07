import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { latestSitePrice, latestStorePrice } from './variant-pricing';

type Db = Prisma.TransactionClient | PrismaService;

// Fase 2, PR-C (ADR-0009, item 4): o único canal hoje é o site.
export const SITE_CHANNEL = 'site' as const;

export type PublicationGap =
  'active' | 'slug' | 'shortDescription' | 'image' | 'price';

const GAP_LABEL: Record<PublicationGap, string> = {
  active: 'produto ativo',
  slug: 'endereço no site (slug)',
  shortDescription: 'descrição curta',
  image: 'pelo menos uma foto',
  price: 'uma variação no site com preço',
};

/**
 * O que falta para o produto aparecer no site. Vazio = pode publicar.
 * A variação conta se está ativa, não foi tirada do site e tem preço maior
 * que zero (o do site, se houver; senão o da loja — ADR-0018).
 */
export async function publicationGaps(
  db: Db,
  companyId: string,
  productId: string,
): Promise<PublicationGap[]> {
  const product = await db.product.findFirst({
    where: { id: productId, companyId, deletedAt: null },
    select: { status: true, slug: true, shortDescription: true },
  });
  if (!product) return ['active'];
  const [images, variants] = await Promise.all([
    db.productImage.count({
      where: { companyId, productId, deletedAt: null },
    }),
    db.productVariant.findMany({
      where: { companyId, productId, deletedAt: null, status: 'active' },
      select: {
        id: true,
        channelListings: {
          where: { channel: SITE_CHANNEL },
          select: { published: true },
        },
      },
    }),
  ]);
  const visible = variants.filter(
    (variant) => variant.channelListings[0]?.published !== false,
  );
  let priced = false;
  for (const variant of visible) {
    const price =
      (await latestSitePrice(db, companyId, variant.id)) ??
      (await latestStorePrice(db, companyId, variant.id));
    if (price && price.salePrice.greaterThan(0)) {
      priced = true;
      break;
    }
  }
  const gaps: PublicationGap[] = [];
  if (product.status !== 'active') gaps.push('active');
  if (!product.slug) gaps.push('slug');
  if (!product.shortDescription?.trim()) gaps.push('shortDescription');
  if (images === 0) gaps.push('image');
  if (!priced) gaps.push('price');
  return gaps;
}

function describe(gaps: PublicationGap[]) {
  return gaps.map((gap) => GAP_LABEL[gap]).join(', ');
}

export async function assertPublishable(
  db: Db,
  companyId: string,
  productId: string,
) {
  const gaps = await publicationGaps(db, companyId, productId);
  if (gaps.length > 0)
    throw new AppError(
      'PUBLISH_REQUIREMENTS',
      `Para publicar no site, falta: ${describe(gaps)}.`,
      HttpStatus.BAD_REQUEST,
      undefined,
      { missing: gaps },
    );
}

/**
 * Chamado depois de uma mudança, dentro da mesma transação: se o produto está
 * publicado e a mudança tirou um requisito, recusa (e a transação desfaz).
 */
export async function assertStillPublishable(
  db: Db,
  companyId: string,
  productId: string,
) {
  const listing = await db.productChannelListing.findFirst({
    where: { companyId, productId, channel: SITE_CHANNEL, published: true },
    select: { id: true },
  });
  if (!listing) return;
  const gaps = await publicationGaps(db, companyId, productId);
  if (gaps.length > 0)
    throw new AppError(
      'PUBLISHED_REQUIREMENTS',
      `O produto está publicado no site e ficaria sem: ${describe(gaps)}. Tire do site antes.`,
      HttpStatus.BAD_REQUEST,
      undefined,
      { missing: gaps },
    );
}
