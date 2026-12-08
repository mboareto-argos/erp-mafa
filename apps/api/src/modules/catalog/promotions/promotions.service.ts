import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import {
  finalSitePrice,
  referencePrice,
  type FinalSitePrice,
  type PriceRow,
  type PromotionRow,
} from './channel-price';
import type { CreatePromotionDto } from './dto/promotion.schema';

type Db = Prisma.TransactionClient | PrismaService;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Uma promoção que já começou não pode ser criada com início muito no
// passado: o histórico praticado não se reescreve.
const START_TOLERANCE_MS = 5 * 60 * 1000;

const PROMOTION_SELECT = {
  id: true,
  productVariantId: true,
  promoPrice: true,
  startsAt: true,
  endsAt: true,
  reason: true,
  createdAt: true,
  cancelledAt: true,
} as const;

export type PromotionStatus = 'agendada' | 'ativa' | 'encerrada' | 'cancelada';

// Fase 3, PR-C (ADR-0018, itens 2, 3 e 5): promoções do site e preço final do
// canal. O preço de referência é sempre calculado do histórico, nunca
// digitado.
@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  /** Histórico de preço e promoções do site, por variação. */
  private async history(db: Db, companyId: string, variantIds: string[]) {
    const [prices, promotions] = await Promise.all([
      db.productPrice.findMany({
        where: { companyId, productVariantId: { in: variantIds } },
        select: {
          productVariantId: true,
          channel: true,
          salePrice: true,
          effectiveFrom: true,
          deletedAt: true,
        },
      }),
      db.productPromotion.findMany({
        where: {
          companyId,
          productVariantId: { in: variantIds },
          channel: 'site',
        },
        select: PROMOTION_SELECT,
        orderBy: { startsAt: 'asc' },
      }),
    ]);
    const byVariant = new Map<
      string,
      { rows: PriceRow[]; promotions: (PromotionRow & { id: string })[] }
    >(variantIds.map((id) => [id, { rows: [], promotions: [] }]));
    for (const price of prices)
      if (price.productVariantId)
        byVariant.get(price.productVariantId)?.rows.push(price);
    for (const promotion of promotions)
      byVariant.get(promotion.productVariantId)?.promotions.push(promotion);
    return byVariant;
  }

  /** Preço final do site por variação (com promoção válida e referência). */
  async finalSitePrices(
    companyId: string,
    variantIds: string[],
    at = new Date(),
    db: Db = this.prisma,
  ): Promise<Map<string, FinalSitePrice>> {
    const result = new Map<string, FinalSitePrice>();
    if (!variantIds.length) return result;
    for (const [id, { rows, promotions }] of await this.history(
      db,
      companyId,
      variantIds,
    )) {
      const price = finalSitePrice(rows, promotions, at);
      if (price) result.set(id, price);
    }
    return result;
  }

  async list(companyId: string, productId: string) {
    const product = await this.findProduct(this.prisma, companyId, productId);
    const variantIds = product.variants.map((variant) => variant.id);
    const history = await this.history(this.prisma, companyId, variantIds);
    const now = new Date();
    return [...history.values()]
      .flatMap(({ rows, promotions }) =>
        promotions.map((promotion) => {
          const reference = referencePrice(
            rows,
            promotions.filter((other) => other !== promotion),
            promotion.startsAt,
          );
          return {
            ...promotion,
            promoPrice: promotion.promoPrice.toString(),
            referencePrice:
              reference && reference.greaterThan(promotion.promoPrice)
                ? reference.toString()
                : null,
            status: status(promotion, now),
          };
        }),
      )
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  }

  async create(
    tenant: CurrentTenantContext,
    productId: string,
    dto: CreatePromotionDto,
  ) {
    const { companyId } = tenant;
    const now = new Date();
    if (dto.endsAt <= now)
      throw new AppError(
        'PROMOTION_IN_PAST',
        'A promoção precisa terminar no futuro.',
        HttpStatus.BAD_REQUEST,
        'endsAt',
      );
    const startsAt =
      dto.startsAt.getTime() < now.getTime() - START_TOLERANCE_MS
        ? null
        : dto.startsAt < now
          ? now
          : dto.startsAt;
    if (!startsAt)
      throw new AppError(
        'PROMOTION_IN_PAST',
        'A promoção não pode começar no passado.',
        HttpStatus.BAD_REQUEST,
        'startsAt',
      );

    return this.prisma.$transaction(async (tx) => {
      const product = await this.findProduct(tx, companyId, productId);
      const variant = product.variants.find(
        (item) => item.id === dto.productVariantId,
      );
      if (!variant)
        throw new AppError(
          'VARIANT_NOT_FOUND',
          'Variação não encontrada neste produto.',
          HttpStatus.NOT_FOUND,
          'productVariantId',
        );
      // Trava a variação: duas criações simultâneas não passam juntas pela
      // conferência de sobreposição.
      await tx.$queryRaw`SELECT id FROM product_variants WHERE id = ${variant.id}::uuid FOR UPDATE`;
      const overlapping = await tx.productPromotion.findFirst({
        where: {
          companyId,
          productVariantId: variant.id,
          channel: 'site',
          startsAt: { lt: dto.endsAt },
          endsAt: { gt: startsAt },
          OR: [{ cancelledAt: null }, { cancelledAt: { gt: startsAt } }],
        },
        select: { startsAt: true, endsAt: true },
      });
      if (overlapping)
        throw new AppError(
          'PROMOTION_OVERLAP',
          'Já existe uma promoção desta variação nesse período.',
          HttpStatus.CONFLICT,
          'startsAt',
          {
            startsAt: overlapping.startsAt.toISOString(),
            endsAt: overlapping.endsAt.toISOString(),
          },
        );

      const created = await tx.productPromotion.create({
        data: {
          companyId,
          productVariantId: variant.id,
          channel: 'site',
          promoPrice: new Prisma.Decimal(dto.promoPrice),
          startsAt,
          endsAt: dto.endsAt,
          reason: dto.reason || null,
          createdBy: tenant.userId,
          // Começa já: o aviso sai agora; agendada, o job avisa no início.
          startNotifiedAt: startsAt <= now ? now : null,
        },
        select: PROMOTION_SELECT,
      });
      if (startsAt <= now)
        await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_promotion.created',
        entityType: 'product_promotion',
        entityId: created.id,
        afterData: {
          productVariantId: variant.id,
          channel: 'site',
          promoPrice: created.promoPrice.toString(),
          startsAt: created.startsAt.toISOString(),
          endsAt: created.endsAt.toISOString(),
        },
        reason: dto.reason,
      });
      return { ...created, promoPrice: created.promoPrice.toString() };
    });
  }

  async cancel(
    tenant: CurrentTenantContext,
    productId: string,
    promotionId: string,
  ) {
    const { companyId } = tenant;
    if (!UUID.test(promotionId)) throw notFound();
    return this.prisma.$transaction(async (tx) => {
      const product = await this.findProduct(tx, companyId, productId);
      const promotion = await tx.productPromotion.findFirst({
        where: {
          id: promotionId,
          companyId,
          productVariantId: { in: product.variants.map((item) => item.id) },
        },
        select: PROMOTION_SELECT,
      });
      if (!promotion) throw notFound();
      const now = new Date();
      if (promotion.cancelledAt || promotion.endsAt <= now)
        throw new AppError(
          'PROMOTION_CLOSED',
          'Esta promoção já terminou ou foi cancelada.',
          HttpStatus.CONFLICT,
        );
      const cancelled = await tx.productPromotion.update({
        where: { id: promotion.id },
        data: { cancelledAt: now, cancelledBy: tenant.userId },
        select: PROMOTION_SELECT,
      });
      // Só muda o site se já estava valendo.
      if (promotion.startsAt <= now)
        await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_promotion.cancelled',
        entityType: 'product_promotion',
        entityId: promotion.id,
        beforeData: { status: status(promotion, now) },
        afterData: { cancelledAt: now.toISOString() },
      });
      return { ...cancelled, promoPrice: cancelled.promoPrice.toString() };
    });
  }

  private async findProduct(db: Db, companyId: string, productId: string) {
    const product = UUID.test(productId)
      ? await db.product.findFirst({
          where: { id: productId, companyId, deletedAt: null },
          select: {
            id: true,
            variants: { where: { deletedAt: null }, select: { id: true } },
          },
        })
      : null;
    if (!product)
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    return product;
  }
}

function status(
  promotion: { startsAt: Date; endsAt: Date; cancelledAt: Date | null },
  now: Date,
): PromotionStatus {
  if (promotion.cancelledAt) return 'cancelada';
  if (promotion.endsAt <= now) return 'encerrada';
  return promotion.startsAt <= now ? 'ativa' : 'agendada';
}

const notFound = () =>
  new AppError(
    'PROMOTION_NOT_FOUND',
    'Promoção não encontrada.',
    HttpStatus.NOT_FOUND,
  );
