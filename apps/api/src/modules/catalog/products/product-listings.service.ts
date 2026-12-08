import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import {
  ProductListingDto,
  VariantListingDto,
} from './dto/channel-listing.schema';
import {
  SITE_CHANNEL,
  assertPublishable,
  assertStillPublishable,
} from './site-publication';

type Tx = Prisma.TransactionClient;

const LISTING_SELECT = {
  published: true,
  featured: true,
  position: true,
  publishedAt: true,
} satisfies Prisma.ProductChannelListingSelect;

// Fase 2, PR-C (ADR-0009, item 4): publicação por canal. Publicar exige o
// mínimo para a vitrine (ativo, slug, descrição curta, foto e preço). O que
// sai no canal, e sem custo, é decidido nas rotas do canal (PR-F, ADR-0008).
@Injectable()
export class ProductListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async setProduct(
    tenant: CurrentTenantContext,
    productId: string,
    dto: ProductListingDto,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const before = await tx.productChannelListing.findUnique({
        where: {
          companyId_productId_channel: {
            companyId,
            productId,
            channel: SITE_CHANNEL,
          },
        },
        select: LISTING_SELECT,
      });
      if (dto.published) await assertPublishable(tx, companyId, productId);
      const publishedAt = dto.published
        ? before?.published
          ? before.publishedAt
          : new Date()
        : (before?.publishedAt ?? null);
      const listing = await tx.productChannelListing.upsert({
        where: {
          companyId_productId_channel: {
            companyId,
            productId,
            channel: SITE_CHANNEL,
          },
        },
        create: {
          companyId,
          productId,
          channel: SITE_CHANNEL,
          published: dto.published,
          featured: dto.featured ?? false,
          position: dto.position ?? null,
          publishedAt,
          updatedBy: tenant.userId,
        },
        update: {
          published: dto.published,
          featured: dto.featured,
          position: dto.position,
          publishedAt,
          updatedBy: tenant.userId,
        },
        select: LISTING_SELECT,
      });
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product.channel_listing_updated',
        entityType: 'product',
        entityId: productId,
        beforeData: { channel: SITE_CHANNEL, ...plain(before) },
        afterData: { channel: SITE_CHANNEL, ...plain(listing) },
      });
      return listing;
    });
  }

  async setVariant(
    tenant: CurrentTenantContext,
    productId: string,
    variantId: string,
    dto: VariantListingDto,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const variant = await tx.productVariant.findFirst({
        where: { id: variantId, companyId, productId, deletedAt: null },
        select: { id: true },
      });
      if (!variant)
        throw new AppError(
          'VARIANT_NOT_FOUND',
          'Variação não encontrada neste produto.',
          HttpStatus.NOT_FOUND,
        );
      const listing = await tx.variantChannelListing.upsert({
        where: {
          companyId_productVariantId_channel: {
            companyId,
            productVariantId: variantId,
            channel: SITE_CHANNEL,
          },
        },
        create: {
          companyId,
          productVariantId: variantId,
          channel: SITE_CHANNEL,
          published: dto.published,
          updatedBy: tenant.userId,
        },
        update: { published: dto.published, updatedBy: tenant.userId },
        select: { published: true },
      });
      // Tirar a última variação com preço de um produto publicado deixaria a
      // vitrine sem nada para vender.
      if (!dto.published)
        await assertStillPublishable(tx, companyId, productId);
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_variant.channel_listing_updated',
        entityType: 'product_variant',
        entityId: variantId,
        afterData: { channel: SITE_CHANNEL, published: listing.published },
      });
      return listing;
    });
  }

  private async findProduct(tx: Tx, companyId: string, productId: string) {
    const product = await tx.product.findFirst({
      where: { id: productId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!product)
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
  }
}

function plain(
  listing: {
    published: boolean;
    featured: boolean;
    position: number | null;
    publishedAt: Date | null;
  } | null,
) {
  if (!listing) return { published: false };
  return {
    published: listing.published,
    featured: listing.featured,
    position: listing.position,
    publishedAt: listing.publishedAt?.toISOString() ?? null,
  };
}
