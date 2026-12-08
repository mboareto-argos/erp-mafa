import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { SITE_CHANNEL } from '../../catalog/products/site-publication';
import { PromotionsService } from '../../catalog/promotions/promotions.service';
import { SiteAvailabilityService } from '../../inventory/availability/site-availability.service';
import { InventoryService } from '../../inventory/inventory.service';
import { snapshotKitComponents } from '../../inventory/kits/kits.service';

export type SiteSaleItemInput = {
  productVariantId: string;
  quantity: number;
  // Preço que o site mostrou ao cliente, em texto decimal.
  unitPrice: string;
};

export type PlacedSiteSaleItem = {
  productVariantId: string;
  quantity: number;
  unitPrice: string;
  fulfillment: 'reserved' | 'on_order';
};

const MINUTE = 60_000;

// Fase 3, PR-D (ADR-0022, itens 2 a 5; D12, D13, D14): a venda do canal
// `site`. O preço de cada item é sempre o preço final do site no momento
// (promoção, preço do site ou da loja); o canal só confirma o que mostrou.
// Itens com unidade livre são reservados por `site_reservation_minutes`;
// sem unidade livre, entram por encomenda se a variação aceitar. A venda
// presencial não passa por aqui e não muda. O pedido online (PR-F) chama
// `place` dentro da própria transação.
@Injectable()
export class SiteSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly availability: SiteAvailabilityService,
    private readonly promotions: PromotionsService,
    private readonly audit: AuditService,
  ) {}

  async place(
    companyId: string,
    items: SiteSaleItemInput[],
    options: { customerId?: string; createdBy?: string; now?: Date } = {},
  ) {
    const now = options.now ?? new Date();
    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { siteReservationMinutes: true, siteMaxPerOrder: true },
    });
    this.checkItems(items, company.siteMaxPerOrder);
    const ids = items.map((item) => item.productVariantId);

    const visible = await this.prisma.productVariant.findMany({
      where: {
        companyId,
        id: { in: ids },
        status: 'active',
        deletedAt: null,
        NOT: {
          channelListings: {
            some: { channel: SITE_CHANNEL, published: false },
          },
        },
        product: {
          deletedAt: null,
          status: 'active',
          slug: { not: null },
          shortDescription: { not: null },
          channelListings: { some: { channel: SITE_CHANNEL, published: true } },
        },
      },
      select: {
        id: true,
        productId: true,
        product: { select: { kitMode: true } },
      },
    });
    const prices = await this.promotions.finalSitePrices(companyId, ids, now);
    const unavailable = ids.filter(
      (id) =>
        !visible.some((variant) => variant.id === id) ||
        !prices.get(id)?.price.greaterThan(0),
    );
    if (unavailable.length)
      throw new AppError(
        'VARIANT_UNAVAILABLE',
        'Algum item não está mais à venda no site.',
        HttpStatus.CONFLICT,
        'items',
        { productVariantIds: unavailable },
      );

    // D12: preço sempre do ERP. Qualquer divergência recusa o pedido inteiro
    // e devolve os preços atuais de todos os itens.
    const changed = items.some(
      (item) =>
        !prices.get(item.productVariantId)!.price.equals(item.unitPrice),
    );
    if (changed)
      throw new AppError(
        'PRICE_CHANGED',
        'O preço de algum item mudou. Confira os valores atuais.',
        HttpStatus.CONFLICT,
        'items',
        {
          items: items.map((item) => ({
            productVariantId: item.productVariantId,
            price: prices.get(item.productVariantId)!.price.toString(),
          })),
        },
      );

    return this.prisma.$transaction(async (tx) => {
      const availability = await this.availability.forVariants(
        companyId,
        ids,
        tx,
      );
      const plan = items.map((item) => {
        const state = availability.get(item.productVariantId)!;
        if (state.free.greaterThanOrEqualTo(item.quantity))
          return { ...item, fulfillment: 'reserved' as const };
        if (state.acceptsBackorder)
          return { ...item, fulfillment: 'on_order' as const };
        throw outOfStock(item.productVariantId);
      });

      const lines = plan.map((item) => ({
        ...item,
        price: prices.get(item.productVariantId)!.price,
      }));
      const total = lines.reduce(
        (sum, line) => sum.add(line.price.mul(line.quantity)),
        new Prisma.Decimal(0),
      );
      const sale = await tx.sale.create({
        data: {
          companyId,
          customerId: options.customerId,
          channel: 'site',
          subtotal: total,
          discount: 0,
          total,
          createdBy: options.createdBy,
          items: {
            create: lines.map((line) => ({
              companyId,
              productVariantId: line.productVariantId,
              quantity: line.quantity,
              unitPrice: line.price,
              discount: 0,
              isGift: false,
              fulfillment: line.fulfillment,
              createdBy: options.createdBy,
            })),
          },
        },
        include: { items: true },
      });

      const expiresAt = new Date(
        now.getTime() + company.siteReservationMinutes * MINUTE,
      );
      for (const line of lines) {
        if (line.fulfillment !== 'reserved') continue;
        const variant = visible.find(
          (item) => item.id === line.productVariantId,
        )!;
        const saleItem = sale.items.find(
          (item) => item.productVariantId === line.productVariantId,
        )!;
        try {
          if (variant.product.kitMode === 'on_demand') {
            const snapshot = await snapshotKitComponents(
              tx,
              companyId,
              variant.productId,
            );
            for (const component of snapshot)
              await this.inventory.reserveStock(tx, {
                companyId,
                productVariantId: component.productVariantId,
                quantity: new Prisma.Decimal(line.quantity).mul(
                  component.quantity,
                ),
                saleId: sale.id,
                createdBy: options.createdBy,
                expiresAt,
              });
            await tx.saleItem.update({
              where: { id: saleItem.id },
              data: { kitComponents: snapshot },
            });
          } else {
            await this.inventory.reserveStock(tx, {
              companyId,
              productVariantId: line.productVariantId,
              quantity: line.quantity,
              saleId: sale.id,
              createdBy: options.createdBy,
              expiresAt,
            });
          }
        } catch (error) {
          // Outro pedido levou a última unidade entre a consulta e a baixa
          // condicional (Fase 1, N1): recusa este pedido inteiro.
          if (error instanceof AppError && error.code === 'STOCK_INSUFFICIENT')
            throw outOfStock(line.productVariantId);
          throw error;
        }
      }

      const reserved = lines.some((line) => line.fulfillment === 'reserved');
      const placed = await tx.sale.update({
        where: { id: sale.id },
        data: { status: reserved ? 'reserved' : 'draft' },
      });
      await this.audit.record(tx, {
        companyId,
        userId: options.createdBy,
        action: 'sale.site_placed',
        entityType: 'sale',
        entityId: sale.id,
        afterData: {
          total: total.toString(),
          reservationExpiresAt: reserved ? expiresAt.toISOString() : null,
          items: lines.map((line) => ({
            productVariantId: line.productVariantId,
            quantity: line.quantity,
            unitPrice: line.price.toString(),
            fulfillment: line.fulfillment,
          })),
        },
      });
      return {
        sale: placed,
        reservationExpiresAt: reserved ? expiresAt : null,
        items: lines.map((line): PlacedSiteSaleItem => ({
          productVariantId: line.productVariantId,
          quantity: line.quantity,
          unitPrice: line.price.toString(),
          fulfillment: line.fulfillment,
        })),
      };
    });
  }

  // D14: unidades inteiras, de 1 até o limite da empresa por variação; cada
  // variação aparece uma vez só.
  private checkItems(items: SiteSaleItemInput[], maxPerOrder: number) {
    if (items.length === 0)
      throw new AppError(
        'ORDER_EMPTY',
        'O pedido precisa de ao menos um item.',
        HttpStatus.BAD_REQUEST,
        'items',
      );
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.productVariantId))
        throw new AppError(
          'DUPLICATE_ITEM',
          'A mesma variação aparece mais de uma vez no pedido.',
          HttpStatus.BAD_REQUEST,
          'items',
          { productVariantId: item.productVariantId },
        );
      seen.add(item.productVariantId);
      if (
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > maxPerOrder
      )
        throw new AppError(
          'ORDER_LIMIT_EXCEEDED',
          `Cada variação aceita de 1 a ${maxPerOrder} unidades por pedido.`,
          HttpStatus.BAD_REQUEST,
          'items.quantity',
          { productVariantId: item.productVariantId, maxPerOrder },
        );
      if (!/^\d+(\.\d{1,2})?$/.test(item.unitPrice))
        throw new AppError(
          'INVALID_PRICE',
          'Preço inválido.',
          HttpStatus.BAD_REQUEST,
          'items.unitPrice',
        );
    }
  }
}

function outOfStock(productVariantId: string) {
  return new AppError(
    'OUT_OF_STOCK',
    'Algum item acabou de esgotar.',
    HttpStatus.CONFLICT,
    'items',
    { productVariantId },
  );
}
