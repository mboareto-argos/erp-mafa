import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { InventoryService } from '../inventory.service';

export type SiteAvailability = 'available' | 'on_order' | 'unavailable';

export type VariantAvailability = {
  status: SiteAvailability;
  // Unidades livres (saldo disponível mais reserva vencida). Só para uso
  // interno: o canal recebe o estado, nunca o número (ADR-0022, item 4).
  free: Prisma.Decimal;
  acceptsBackorder: boolean;
};

const ZERO = new Prisma.Decimal(0);

// Fase 3, PR-D (ADR-0022, item 4; K2): disponibilidade por estado.
// - available: há ao menos uma unidade livre;
// - on_order: sem unidade livre e a variação aceita encomenda;
// - unavailable: nenhum dos dois.
// Kit montado na hora conta pelas peças (BR §10.3, regra 12); kit montado
// tem saldo próprio.
@Injectable()
export class SiteAvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
  ) {}

  async forVariants(
    companyId: string,
    variantIds: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Map<string, VariantAvailability>> {
    const result = new Map<string, VariantAvailability>();
    if (variantIds.length === 0) return result;

    const variants = await db.productVariant.findMany({
      where: { companyId, id: { in: variantIds } },
      select: {
        id: true,
        acceptsBackorder: true,
        product: { select: { id: true, kitMode: true } },
      },
    });
    const kitProductIds = variants
      .filter((variant) => variant.product.kitMode === 'on_demand')
      .map((variant) => variant.product.id);
    const components = kitProductIds.length
      ? await db.productKitComponent.findMany({
          where: {
            companyId,
            kitProductId: { in: kitProductIds },
            deletedAt: null,
          },
          select: {
            kitProductId: true,
            componentVariantId: true,
            quantity: true,
          },
        })
      : [];

    const stockIds = [
      ...new Set([
        ...variants.map((variant) => variant.id),
        ...components.map((component) => component.componentVariantId),
      ]),
    ];
    const [balances, expired] = await Promise.all([
      db.stockBalance.findMany({
        where: { companyId, productVariantId: { in: stockIds } },
        select: { productVariantId: true, quantityAvailable: true },
      }),
      this.inventory.expiredReserved(db, companyId, stockIds),
    ]);
    const free = new Map<string, Prisma.Decimal>();
    for (const balance of balances)
      free.set(
        balance.productVariantId,
        new Prisma.Decimal(balance.quantityAvailable),
      );
    for (const [id, held] of expired)
      free.set(id, (free.get(id) ?? ZERO).add(held));

    for (const variant of variants) {
      let units: Prisma.Decimal;
      if (variant.product.kitMode === 'on_demand') {
        const parts = components.filter(
          (component) => component.kitProductId === variant.product.id,
        );
        units = parts.length
          ? Prisma.Decimal.min(
              ...parts.map((part) =>
                (free.get(part.componentVariantId) ?? ZERO)
                  .div(part.quantity)
                  .floor(),
              ),
            )
          : ZERO;
      } else {
        units = free.get(variant.id) ?? ZERO;
      }
      units = Prisma.Decimal.max(units, ZERO);
      result.set(variant.id, {
        free: units,
        acceptsBackorder: variant.acceptsBackorder,
        status: units.greaterThanOrEqualTo(1)
          ? 'available'
          : variant.acceptsBackorder
            ? 'on_order'
            : 'unavailable',
      });
    }
    return result;
  }
}
