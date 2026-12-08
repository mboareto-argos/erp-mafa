import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { SiteAvailabilityService } from '../../inventory/availability/site-availability.service';
import { InventoryService } from '../../inventory/inventory.service';
import { snapshotKitComponents } from '../../inventory/kits/kits.service';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { BACKORDER_MAX_BUSINESS_DAYS, businessDeadline } from './business-days';

type Tx = Prisma.TransactionClient;

// Pedido pago e ainda na loja: só ele espera mercadoria (ADR-0022, item 5).
const WAITING_ORDER = ['paid', 'preparing'] as const;
const OPEN_PURCHASE = ['draft', 'ordered', 'partially_received'] as const;

// Fase 3, PR-G (ADR-0005, itens 3 e 4; ADR-0022, itens 5, 7 e 8; D19): o
// item por encomenda de um pedido pago é ligado ao item da compra que vai
// trazê-lo. No recebimento, a mercadoria entra no estoque e já fica reservada
// para o pedido, sem prazo, para não ser vendida a outra pessoa. Se sobrar
// unidade livre no estoque (outro pedido cancelado, compra fora do ERP), a
// equipe reserva direto do estoque. Com todos os itens reservados, o pedido
// pode ser enviado.
@Injectable()
export class BackordersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly availability: SiteAvailabilityService,
    private readonly audit: AuditService,
  ) {}

  /** Prazo máximo da encomenda: 15 dias úteis a partir do pagamento (D19). */
  deadline(paidAt: Date) {
    return businessDeadline(paidAt, BACKORDER_MAX_BUSINESS_DAYS);
  }

  // Itens de compra abertos que podem trazer cada item por encomenda do
  // pedido, com a quantidade ainda livre para ligar, e o saldo livre hoje.
  async options(companyId: string, orderId: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.findOrder(tx, companyId, orderId);
      const pending = order.sale.items.filter(
        (item) => item.fulfillment === 'on_order',
      );
      const variantIds = [
        ...new Set(pending.map((item) => item.productVariantId)),
      ];
      const [purchaseItems, availability] = await Promise.all([
        tx.purchaseItem.findMany({
          where: {
            companyId,
            productVariantId: { in: variantIds },
            deletedAt: null,
            purchase: { status: { in: [...OPEN_PURCHASE] }, deletedAt: null },
          },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            productVariantId: true,
            quantity: true,
            quantityReceived: true,
            purchase: {
              select: {
                id: true,
                status: true,
                createdAt: true,
                supplier: { select: { name: true } },
              },
            },
          },
        }),
        this.availability.forVariants(companyId, variantIds, tx),
      ]);
      const linked = await this.linkedQuantities(
        tx,
        purchaseItems.map((item) => item.id),
      );
      return {
        items: pending.map((item) => ({
          saleItemId: item.id,
          productVariantId: item.productVariantId,
          quantity: item.quantity.toString(),
          purchaseItemId: item.purchaseItemId,
          freeStock: (
            availability.get(item.productVariantId)?.free ??
            new Prisma.Decimal(0)
          ).toString(),
          purchases: purchaseItems
            .filter(
              (candidate) =>
                candidate.productVariantId === item.productVariantId,
            )
            .map((candidate) => ({
              purchaseItemId: candidate.id,
              purchaseId: candidate.purchase.id,
              purchaseStatus: candidate.purchase.status,
              supplierName: candidate.purchase.supplier?.name ?? null,
              createdAt: candidate.purchase.createdAt,
              open: this.openQuantity(candidate, linked, item.id).toString(),
            })),
        })),
      };
    });
  }

  async link(
    tenant: CurrentTenantContext,
    orderId: string,
    saleItemId: string,
    purchaseItemId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { order, item } = await this.pendingItem(
        tx,
        tenant.companyId,
        orderId,
        saleItemId,
      );
      if (item.productVariant.product.kitMode === 'on_demand')
        throw new AppError(
          'KIT_NOT_PURCHASABLE',
          'Kit montado na hora não é comprado: compre as peças e reserve do estoque.',
          HttpStatus.CONFLICT,
          'saleItemId',
        );
      // Trava o item da compra: duas ligações ao mesmo tempo não passam do
      // que ainda falta receber.
      if (UUID.test(purchaseItemId))
        await tx.$queryRaw`SELECT id FROM purchase_items WHERE id = ${purchaseItemId}::uuid AND company_id = ${tenant.companyId}::uuid FOR UPDATE`;
      const candidate = UUID.test(purchaseItemId)
        ? await tx.purchaseItem.findFirst({
            where: {
              id: purchaseItemId,
              companyId: tenant.companyId,
              deletedAt: null,
              purchase: {
                status: { in: [...OPEN_PURCHASE] },
                deletedAt: null,
              },
            },
            select: {
              id: true,
              productVariantId: true,
              quantity: true,
              quantityReceived: true,
              purchaseId: true,
            },
          })
        : null;
      if (!candidate || candidate.productVariantId !== item.productVariantId)
        throw new AppError(
          'INVALID_PURCHASE_ITEM',
          'Escolha uma compra aberta do mesmo produto.',
          HttpStatus.BAD_REQUEST,
          'purchaseItemId',
        );
      const linked = await this.linkedQuantities(tx, [candidate.id]);
      const open = this.openQuantity(candidate, linked, item.id);
      if (open.lessThan(item.quantity))
        throw new AppError(
          'PURCHASE_ITEM_INSUFFICIENT',
          'Esta compra não tem unidades livres suficientes para o pedido.',
          HttpStatus.CONFLICT,
          'purchaseItemId',
          { open: open.toString(), needed: item.quantity.toString() },
        );
      await tx.saleItem.update({
        where: { id: item.id },
        data: { purchaseItemId: candidate.id },
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'online_order.backorder_linked',
        entityType: 'online_order',
        entityId: order.id,
        beforeData: { purchaseItemId: item.purchaseItemId },
        afterData: {
          saleItemId: item.id,
          purchaseItemId: candidate.id,
          purchaseId: candidate.purchaseId,
        },
      });
      return { saleItemId: item.id, purchaseItemId: candidate.id };
    });
  }

  // Unidade livre no estoque: reserva já, sem esperar a compra.
  async reserveFromStock(
    tenant: CurrentTenantContext,
    orderId: string,
    saleItemId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const { order, item } = await this.pendingItem(
        tx,
        tenant.companyId,
        orderId,
        saleItemId,
      );
      await this.reserveItem(tx, tenant.companyId, order.saleId, item, {
        createdBy: tenant.userId,
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'online_order.backorder_reserved',
        entityType: 'online_order',
        entityId: order.id,
        afterData: { saleItemId: item.id, source: 'stock' },
      });
      return { saleItemId: item.id, fulfillment: 'reserved' as const };
    });
  }

  // Chamado pelo recebimento da compra, na mesma transação: reserva para os
  // pedidos pagos ligados a este item, do mais antigo ao mais novo, enquanto
  // houver quantidade para o item inteiro. O que sobra fica livre.
  async reserveReceived(
    tx: Tx,
    params: {
      companyId: string;
      purchaseItemId: string;
      quantity: Prisma.Decimal.Value;
      createdBy?: string;
    },
  ) {
    let remaining = new Prisma.Decimal(params.quantity);
    const waiting = await tx.saleItem.findMany({
      where: {
        companyId: params.companyId,
        purchaseItemId: params.purchaseItemId,
        fulfillment: 'on_order',
        deletedAt: null,
        sale: {
          status: { in: ['draft', 'reserved'] },
          onlineOrder: { status: { in: [...WAITING_ORDER] } },
        },
      },
      include: {
        productVariant: {
          select: { productId: true, product: { select: { kitMode: true } } },
        },
        sale: {
          select: { onlineOrder: { select: { id: true, paidAt: true } } },
        },
      },
    });
    waiting.sort(
      (a, b) =>
        (a.sale.onlineOrder?.paidAt?.getTime() ?? 0) -
        (b.sale.onlineOrder?.paidAt?.getTime() ?? 0),
    );
    const reserved: string[] = [];
    for (const item of waiting) {
      if (remaining.lessThan(item.quantity)) continue;
      await this.reserveItem(tx, params.companyId, item.saleId, item, {
        createdBy: params.createdBy,
      });
      remaining = remaining.sub(item.quantity);
      reserved.push(item.id);
      await this.audit.record(tx, {
        companyId: params.companyId,
        userId: params.createdBy,
        action: 'online_order.backorder_reserved',
        entityType: 'online_order',
        entityId: item.sale.onlineOrder!.id,
        afterData: {
          saleItemId: item.id,
          source: 'purchase',
          purchaseItemId: params.purchaseItemId,
        },
      });
    }
    return reserved;
  }

  private async reserveItem(
    tx: Tx,
    companyId: string,
    saleId: string,
    item: {
      id: string;
      productVariantId: string;
      quantity: Prisma.Decimal;
      productVariant: {
        productId: string;
        product: { kitMode: string | null };
      };
    },
    options: { createdBy?: string },
  ) {
    try {
      if (item.productVariant.product.kitMode === 'on_demand') {
        const snapshot = await snapshotKitComponents(
          tx,
          companyId,
          item.productVariant.productId,
        );
        for (const component of snapshot)
          await this.inventory.reserveStock(tx, {
            companyId,
            productVariantId: component.productVariantId,
            quantity: item.quantity.mul(component.quantity),
            saleId,
            createdBy: options.createdBy,
          });
        await tx.saleItem.update({
          where: { id: item.id },
          data: { kitComponents: snapshot },
        });
      } else {
        await this.inventory.reserveStock(tx, {
          companyId,
          productVariantId: item.productVariantId,
          quantity: item.quantity,
          saleId,
          createdBy: options.createdBy,
        });
      }
    } catch (error) {
      if (error instanceof AppError && error.code === 'STOCK_INSUFFICIENT')
        throw new AppError(
          'STOCK_INSUFFICIENT',
          'Não há unidades livres no estoque para este item.',
          HttpStatus.CONFLICT,
          'saleItemId',
        );
      throw error;
    }
    await tx.saleItem.update({
      where: { id: item.id },
      data: { fulfillment: 'reserved' },
    });
    await tx.sale.updateMany({
      where: { id: saleId, status: 'draft' },
      data: { status: 'reserved' },
    });
  }

  private async findOrder(tx: Tx, companyId: string, orderId: string) {
    const order = UUID.test(orderId)
      ? await tx.onlineOrder.findFirst({
          where: { id: orderId, companyId },
          include: {
            sale: {
              select: {
                status: true,
                items: {
                  orderBy: { createdAt: 'asc' },
                  include: {
                    productVariant: {
                      select: {
                        productId: true,
                        product: { select: { kitMode: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        })
      : null;
    if (!order)
      throw new AppError(
        'ORDER_NOT_FOUND',
        'Pedido não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    return order;
  }

  private async pendingItem(
    tx: Tx,
    companyId: string,
    orderId: string,
    saleItemId: string,
  ) {
    if (UUID.test(orderId))
      await tx.$queryRaw`SELECT id FROM online_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const order = await this.findOrder(tx, companyId, orderId);
    if (!(WAITING_ORDER as readonly string[]).includes(order.status))
      throw new AppError(
        'ORDER_NOT_WAITING_GOODS',
        'Só o pedido pago e ainda na loja espera mercadoria.',
        HttpStatus.CONFLICT,
        'status',
        { currentStatus: order.status },
      );
    const item = order.sale.items.find(
      (candidate) => candidate.id === saleItemId,
    );
    if (!item || item.fulfillment !== 'on_order')
      throw new AppError(
        'ITEM_NOT_ON_ORDER',
        'Este item não está esperando encomenda.',
        HttpStatus.CONFLICT,
        'saleItemId',
      );
    return { order, item };
  }

  // Quanto de cada item de compra já está prometido a pedidos que ainda
  // esperam a mercadoria.
  private async linkedQuantities(tx: Tx, purchaseItemIds: string[]) {
    if (purchaseItemIds.length === 0)
      return new Map<
        string,
        { saleItemId: string; quantity: Prisma.Decimal }[]
      >();
    const rows = await tx.saleItem.findMany({
      where: {
        purchaseItemId: { in: purchaseItemIds },
        fulfillment: 'on_order',
        deletedAt: null,
        sale: { status: { in: ['draft', 'reserved'] } },
      },
      select: { id: true, purchaseItemId: true, quantity: true },
    });
    const map = new Map<
      string,
      { saleItemId: string; quantity: Prisma.Decimal }[]
    >();
    for (const row of rows) {
      const list = map.get(row.purchaseItemId!) ?? [];
      list.push({ saleItemId: row.id, quantity: row.quantity });
      map.set(row.purchaseItemId!, list);
    }
    return map;
  }

  // Ainda a receber menos o já prometido a outros pedidos.
  private openQuantity(
    candidate: {
      id: string;
      quantity: Prisma.Decimal;
      quantityReceived: Prisma.Decimal;
    },
    linked: Map<string, { saleItemId: string; quantity: Prisma.Decimal }[]>,
    exceptSaleItemId: string,
  ) {
    const promised = (linked.get(candidate.id) ?? [])
      .filter((row) => row.saleItemId !== exceptSaleItemId)
      .reduce((sum, row) => sum.add(row.quantity), new Prisma.Decimal(0));
    return new Prisma.Decimal(candidate.quantity)
      .sub(candidate.quantityReceived)
      .sub(promised);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
