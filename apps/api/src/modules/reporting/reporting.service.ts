import { Injectable } from '@nestjs/common';
import {
  BACKORDER_MAX_BUSINESS_DAYS,
  businessDeadline,
} from '../sales/orders/business-days';
import { Prisma, SaleStatus, SalesChannel } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { CurrentTenantContext } from '../tenancy/jwt-payload.interface';
import {
  calculateAverageTicket,
  calculateMargin,
  calculatePercentChange,
  calculateDre,
} from './reporting-calculations';
import { LATEST_STORE_PRICE } from '../catalog/products/variant-pricing';
import { variantDisplayName } from '../catalog/products/variant-label';

// Vendas canceladas/rascunho nunca compõem faturamento (RN 10.10.24) — só
// vendas efetivamente confirmadas (mesmo que parcial/totalmente devolvidas
// depois, o que já fica refletido em total/cmvCalculated recalculados).
const COUNTED_SALE_STATUSES: SaleStatus[] = [
  'confirmed',
  'partially_returned',
  'returned',
];

type TopProducts = Awaited<ReturnType<ReportingService['getTopProducts']>>;

@Injectable()
export class ReportingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
  ) {}

  async getDashboard(tenant: CurrentTenantContext, from: Date, to: Date) {
    const canViewSales = tenant.permissions.includes('view_sales');
    const canViewInventory = tenant.permissions.includes('view_inventory');
    const canViewExpenses = tenant.permissions.includes('view_expenses');
    const canViewReceivables = tenant.permissions.includes('view_receivables');
    const canViewPayables = tenant.permissions.includes('view_payables');
    const canViewCashFlow = tenant.permissions.includes('view_cash_flow');
    const canViewCost = tenant.permissions.includes('view_cost');
    const canViewProfit = tenant.permissions.includes('view_profit');

    const periodMs = to.getTime() - from.getTime();
    const previousTo = new Date(from.getTime() - 1);
    const previousFrom = new Date(previousTo.getTime() - periodMs);

    const [
      current,
      previous,
      expensesRealized,
      inventorySummary,
      receivablesOpen,
      payablesOpen,
      cashBalance,
      obligations,
      losses,
      previousLosses,
    ] = await Promise.all([
      this.getSalesSummary(tenant.companyId, from, to),
      this.getSalesSummary(tenant.companyId, previousFrom, previousTo),
      this.getRealizedExpenses(tenant.companyId, from, to),
      this.getInventorySummary(tenant.companyId),
      this.getReceivablesOpenBalance(tenant.companyId),
      this.getPayablesOpenBalance(tenant.companyId),
      this.getConsolidatedCashBalance(tenant.companyId),
      this.getOpenObligations(tenant.companyId),
      this.getFractioningLosses(tenant.companyId, from, to),
      this.getFractioningLosses(tenant.companyId, previousFrom, previousTo),
    ]);

    const netProfitEstimated = current.grossProfit
      .sub(losses)
      .sub(current.paymentFees)
      .sub(expensesRealized);
    const previousNetProfitEstimated = previous.grossProfit
      .sub(previousLosses)
      .sub(previous.paymentFees)
      .sub(
        await this.getRealizedExpenses(
          tenant.companyId,
          previousFrom,
          previousTo,
        ),
      );

    const lowStock = await this.inventory.getLowStock(tenant.companyId);
    const productsCount = await this.prisma.product.count({
      where: { companyId: tenant.companyId, status: 'active', deletedAt: null },
    });
    const [overdueReceivablesCount, overduePayablesCount] = await Promise.all([
      canViewReceivables
        ? this.prisma.receivable.count({
            where: {
              companyId: tenant.companyId,
              status: { in: ['pending', 'partially_received'] },
              dueDate: { lt: new Date() },
              deletedAt: null,
            },
          })
        : 0,
      canViewPayables
        ? this.prisma.payable.count({
            where: {
              companyId: tenant.companyId,
              status: { in: ['pending', 'partially_paid'] },
              dueDate: { lt: new Date() },
              deletedAt: null,
            },
          })
        : 0,
    ]);
    const [salesTrend, topProductsResult] = canViewSales
      ? await Promise.all([
          this.getSalesTrend(tenant.companyId, from, to),
          this.getTopProducts(tenant.companyId, from, to, 5, 'quantity'),
        ])
      : [[], { products: [] as TopProducts['products'] }];
    const topProducts = topProductsResult.products.map((product) => ({
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      quantitySold: product.quantitySold,
      revenue: product.revenue,
      ...(canViewProfit ? { profit: product.profit } : {}),
    }));

    const base = {
      period: { from, to },
      ...(canViewSales
        ? {
            revenueGross: current.grossRevenue.toString(),
            revenueNet: current.netRevenue.toString(),
            salesCount: current.salesCount,
            averageTicket:
              calculateAverageTicket(
                current.netRevenue,
                current.salesCount,
              )?.toString() ?? null,
            comparison: {
              revenueNetChangePercent:
                calculatePercentChange(
                  current.netRevenue,
                  previous.netRevenue,
                )?.toString() ?? null,
              salesCountChangePercent:
                calculatePercentChange(
                  current.salesCount,
                  previous.salesCount,
                )?.toString() ?? null,
            },
            salesTrend,
            topProducts,
          }
        : {}),
      ...(canViewExpenses
        ? { expensesRealized: expensesRealized.toString() }
        : {}),
      ...(canViewInventory
        ? { productsCount, lowStockCount: lowStock.length }
        : {}),
      ...(canViewInventory && canViewCost
        ? { inventoryValue: inventorySummary.toString() }
        : {}),
      ...(canViewReceivables
        ? {
            receivablesOpen: receivablesOpen.toString(),
            overdueReceivablesCount,
          }
        : {}),
      ...(canViewPayables
        ? { payablesOpen: payablesOpen.toString(), overduePayablesCount }
        : {}),
      // ADR-0021, item 2: o caixa inclui dinheiro adiantado; a obrigação de
      // entrega aparece ao lado.
      ...(canViewCashFlow
        ? {
            cashBalance: cashBalance.toString(),
            deliveryObligations: obligations.toString(),
          }
        : {}),
    };

    // RN 10.17.2: quem não tem view_cost/view_profit nunca recebe CMV/lucro
    // no dashboard — omitido no servidor, não só escondido no frontend.
    if (!canViewSales || !canViewCost) {
      return base;
    }
    // BR §10.10, regra 19: quanto foi gasto com brindes no período (já
    // incluído no CMV acima). Custo, então só para quem vê custo.
    const gifts = await this.getGiftCost(tenant.companyId, from, to);
    const withCost = {
      ...base,
      cmv: current.cmv.toString(),
      giftCost: gifts.cost.toString(),
      giftCount: gifts.count.toString(),
    };
    if (!canViewProfit) {
      return withCost;
    }

    const savedPolicy = await this.prisma.profitDistributionPolicy.findFirst({
      where: {
        companyId: tenant.companyId,
        effectiveFrom: { lte: to },
        deletedAt: null,
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    const policy = savedPolicy ?? {
      effectiveFrom: null,
      reinvestmentRate: new Prisma.Decimal(60),
      proLaboreRate: new Prisma.Decimal(25),
      reserveRate: new Prisma.Decimal(10),
      marketingRate: new Prisma.Decimal(5),
    };
    const distributable = Prisma.Decimal.max(netProfitEstimated, 0);
    const allocation = (rate: Prisma.Decimal) =>
      distributable.mul(rate).div(100).toDecimalPlaces(2).toString();
    return {
      ...withCost,
      grossProfit: current.grossProfit.toString(),
      netProfitEstimated: netProfitEstimated.toString(),
      margin:
        calculateMargin(current.grossProfit, current.netRevenue)?.toString() ??
        null,
      profitDistribution: {
        applied: netProfitEstimated.greaterThan(0),
        baseAmount: distributable.toString(),
        effectiveFrom: policy.effectiveFrom,
        reinvestment: {
          rate: policy.reinvestmentRate.toString(),
          amount: allocation(policy.reinvestmentRate),
        },
        proLabore: {
          rate: policy.proLaboreRate.toString(),
          amount: allocation(policy.proLaboreRate),
        },
        reserve: {
          rate: policy.reserveRate.toString(),
          amount: allocation(policy.reserveRate),
        },
        marketing: {
          rate: policy.marketingRate.toString(),
          amount: allocation(policy.marketingRate),
        },
      },
      comparison: {
        ...('comparison' in base ? base.comparison : {}),
        grossProfitChangePercent:
          calculatePercentChange(
            current.grossProfit,
            previous.grossProfit,
          )?.toString() ?? null,
        netProfitChangePercent:
          calculatePercentChange(
            netProfitEstimated,
            previousNetProfitEstimated,
          )?.toString() ?? null,
      },
    };
  }

  async getDre(companyId: string, from: Date, to: Date) {
    const [summary, expenses, losses, savedPolicy] = await Promise.all([
      this.getSalesSummary(companyId, from, to),
      this.getRealizedExpenses(companyId, from, to),
      this.getFractioningLosses(companyId, from, to),
      this.prisma.profitDistributionPolicy.findFirst({
        where: { companyId, effectiveFrom: { lte: to }, deletedAt: null },
        orderBy: { effectiveFrom: 'desc' },
      }),
    ]);

    const dre = calculateDre({
      grossRevenue: summary.grossRevenue,
      discountsAndReturns: summary.discountsAndReturns,
      cmv: summary.cmv,
      fractioningLosses: losses,
      paymentFees: summary.paymentFees,
      expenses,
    });

    const policy = savedPolicy ?? {
      effectiveFrom: null,
      reinvestmentRate: new Prisma.Decimal(60),
      proLaboreRate: new Prisma.Decimal(25),
      reserveRate: new Prisma.Decimal(10),
      marketingRate: new Prisma.Decimal(5),
    };
    const distributable = Prisma.Decimal.max(dre.netProfit, 0);
    const allocation = (rate: Prisma.Decimal) =>
      distributable.mul(rate).div(100).toDecimalPlaces(2).toString();
    return {
      period: { from, to },
      grossRevenue: dre.grossRevenue.toString(),
      discountsAndReturns: dre.discountsAndReturns.toString(),
      netRevenue: dre.netRevenue.toString(),
      cmv: dre.cmv.toString(),
      fractioningLosses: dre.fractioningLosses.toString(),
      grossProfit: dre.grossProfit.toString(),
      paymentFees: dre.paymentFees.toString(),
      expenses: dre.expenses.toString(),
      netProfit: dre.netProfit.toString(),
      profitDistribution: {
        applied: dre.netProfit.greaterThan(0),
        effectiveFrom: policy.effectiveFrom,
        baseAmount: distributable.toString(),
        reinvestment: {
          rate: policy.reinvestmentRate.toString(),
          amount: allocation(policy.reinvestmentRate),
        },
        proLabore: {
          rate: policy.proLaboreRate.toString(),
          amount: allocation(policy.proLaboreRate),
        },
        reserve: {
          rate: policy.reserveRate.toString(),
          amount: allocation(policy.reserveRate),
        },
        marketing: {
          rate: policy.marketingRate.toString(),
          amount: allocation(policy.marketingRate),
        },
      },
    };
  }

  // RN 10.18: filtros reproduzíveis, relatório sempre exibe período e
  // critérios usados. Sem filtro de status explícito, considera só vendas
  // que compõem faturamento (mesma regra do dashboard).
  async getSalesReport(
    companyId: string,
    from: Date,
    to: Date,
    channel?: SalesChannel,
    status?: SaleStatus,
  ) {
    // Vendas que compõem faturamento são datadas pela confirmação (Fase 1,
    // N2). Rascunhos e canceladas sem confirmação não têm essa data, então
    // um filtro explícito por esses status continua pela data de criação.
    const byConfirmation = !status || COUNTED_SALE_STATUSES.includes(status);
    const period = { gte: from, lte: to };
    const where: Prisma.SaleWhereInput = {
      companyId,
      ...(byConfirmation ? { confirmedAt: period } : { createdAt: period }),
      ...(channel ? { channel } : {}),
      ...(status ? { status } : { status: { in: COUNTED_SALE_STATUSES } }),
    };

    const [sales, totals] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        include: { customer: true, items: true },
        orderBy: byConfirmation
          ? { confirmedAt: 'desc' }
          : { createdAt: 'desc' },
      }),
      this.prisma.sale.aggregate({
        where,
        _sum: {
          subtotal: true,
          total: true,
          cmvCalculated: true,
          grossProfitCalculated: true,
        },
        _count: { _all: true },
      }),
    ]);

    return {
      period: { from, to },
      filters: { channel: channel ?? null, status: status ?? null },
      totals: {
        grossRevenue: new Prisma.Decimal(totals._sum.subtotal ?? 0).toString(),
        netRevenue: new Prisma.Decimal(totals._sum.total ?? 0).toString(),
        cmv: new Prisma.Decimal(totals._sum.cmvCalculated ?? 0).toString(),
        grossProfit: new Prisma.Decimal(
          totals._sum.grossProfitCalculated ?? 0,
        ).toString(),
        salesCount: totals._count._all,
      },
      sales,
    };
  }

  // Produtos mais vendidos/mais lucrativos (§10.17/§10.18) — líquido de
  // devoluções (mesma lógica de calculateCmvAndProfit em Sales).
  async getTopProducts(
    companyId: string,
    from: Date,
    to: Date,
    limit: number,
    orderBy: 'quantity' | 'profit',
  ) {
    const items = await this.prisma.saleItem.findMany({
      where: {
        companyId,
        sale: {
          status: { in: COUNTED_SALE_STATUSES },
          confirmedAt: { gte: from, lte: to },
        },
      },
      include: { productVariant: { include: { product: true } } },
    });

    const byProduct = new Map<
      string,
      {
        productId: string;
        sku: string;
        name: string;
        quantity: Prisma.Decimal;
        revenue: Prisma.Decimal;
        cmv: Prisma.Decimal;
      }
    >();
    for (const item of items) {
      const product = item.productVariant.product;
      const remaining = new Prisma.Decimal(item.quantity).sub(
        item.quantityReturned,
      );
      if (remaining.lessThanOrEqualTo(0)) continue;

      const revenue = remaining.mul(item.unitPrice);
      const cmv = remaining.mul(item.unitCostAtSale ?? 0);
      const existing = byProduct.get(product.id) ?? {
        productId: product.id,
        sku: product.sku,
        name: product.name,
        quantity: new Prisma.Decimal(0),
        revenue: new Prisma.Decimal(0),
        cmv: new Prisma.Decimal(0),
      };
      existing.quantity = existing.quantity.add(remaining);
      existing.revenue = existing.revenue.add(revenue);
      existing.cmv = existing.cmv.add(cmv);
      byProduct.set(product.id, existing);
    }

    const list = Array.from(byProduct.values())
      .sort((a, b) => {
        const aValue = orderBy === 'profit' ? a.revenue.sub(a.cmv) : a.quantity;
        const bValue = orderBy === 'profit' ? b.revenue.sub(b.cmv) : b.quantity;
        return bValue.sub(aValue).toNumber();
      })
      .slice(0, limit)
      .map((p) => ({
        productId: p.productId,
        sku: p.sku,
        name: p.name,
        quantitySold: p.quantity.toString(),
        revenue: p.revenue.toString(),
        profit: p.revenue.sub(p.cmv).toString(),
      }));

    return { period: { from, to }, orderBy, products: list };
  }

  // Valor de estoque atual, por produto e total (RN 11.10: quantidade x
  // custo médio atual).
  async getInventoryValueReport(companyId: string) {
    const balances = await this.prisma.stockBalance.findMany({
      where: { companyId },
      include: {
        productVariant: {
          include: { product: true, prices: LATEST_STORE_PRICE },
        },
      },
    });

    const products = balances.map((balance) => {
      const product = balance.productVariant.product;
      const unitCost = new Prisma.Decimal(
        balance.productVariant.prices[0]?.costPrice ?? 0,
      );
      const value = new Prisma.Decimal(balance.quantityAvailable).mul(unitCost);
      return {
        productId: product.id,
        productVariantId: balance.productVariantId,
        // A variação implícita antiga segue o SKU do produto, que pode ter
        // sido editado depois da criação.
        sku: balance.productVariant.type
          ? balance.productVariant.skuVariant
          : product.sku,
        name: variantDisplayName(product.name, balance.productVariant),
        quantityAvailable: balance.quantityAvailable.toString(),
        unitCost: unitCost.toString(),
        value: value.toString(),
      };
    });

    const total = products.reduce(
      (sum, p) => sum.add(new Prisma.Decimal(p.value)),
      new Prisma.Decimal(0),
    );

    return { total: total.toString(), products };
  }

  private async getGiftCost(companyId: string, from: Date, to: Date) {
    const items = await this.prisma.saleItem.findMany({
      where: {
        companyId,
        isGift: true,
        deletedAt: null,
        sale: {
          status: { in: COUNTED_SALE_STATUSES },
          confirmedAt: { gte: from, lte: to },
        },
      },
      select: { quantity: true, quantityReturned: true, unitCostAtSale: true },
    });
    return items.reduce(
      (acc, item) => {
        const given = new Prisma.Decimal(item.quantity).sub(
          item.quantityReturned,
        );
        return {
          cost: acc.cost.add(given.mul(item.unitCostAtSale ?? 0)),
          count: acc.count.add(given),
        };
      },
      { cost: new Prisma.Decimal(0), count: new Prisma.Decimal(0) },
    );
  }

  private async getSalesSummary(companyId: string, from: Date, to: Date) {
    const [salesAgg, feesAgg, advanceFeesAgg] = await Promise.all([
      this.prisma.sale.aggregate({
        where: {
          companyId,
          status: { in: COUNTED_SALE_STATUSES },
          confirmedAt: { gte: from, lte: to },
        },
        _sum: {
          subtotal: true,
          discount: true,
          total: true,
          cmvCalculated: true,
          grossProfitCalculated: true,
        },
        _count: { _all: true },
      }),
      this.prisma.salePayment.aggregate({
        where: {
          companyId,
          sale: { status: { in: COUNTED_SALE_STATUSES } },
          createdAt: { gte: from, lte: to },
        },
        _sum: { feeAmount: true },
      }),
      // Fase 3, PR-E (ADR-0021, item 3): a tarifa do pagamento antecipado é
      // despesa do período da aprovação, mesmo se a venda for confirmada
      // depois ou cancelada.
      this.prisma.customerAdvanceMovement.aggregate({
        where: {
          companyId,
          type: 'credit',
          occurredAt: { gte: from, lte: to },
        },
        _sum: { feeAmount: true },
      }),
    ]);

    const grossRevenue = new Prisma.Decimal(salesAgg._sum.subtotal ?? 0);
    const netRevenue = new Prisma.Decimal(salesAgg._sum.total ?? 0);
    return {
      grossRevenue,
      netRevenue,
      discountsAndReturns: grossRevenue.sub(netRevenue),
      cmv: new Prisma.Decimal(salesAgg._sum.cmvCalculated ?? 0),
      grossProfit: new Prisma.Decimal(salesAgg._sum.grossProfitCalculated ?? 0),
      paymentFees: new Prisma.Decimal(feesAgg._sum.feeAmount ?? 0).add(
        advanceFeesAgg._sum.feeAmount ?? 0,
      ),
      salesCount: salesAgg._count._all,
    };
  }

  private async getSalesTrend(companyId: string, from: Date, to: Date) {
    const sales = await this.prisma.sale.findMany({
      where: {
        companyId,
        status: { in: COUNTED_SALE_STATUSES },
        confirmedAt: { gte: from, lte: to },
      },
      select: { confirmedAt: true, createdAt: true, total: true },
      orderBy: { confirmedAt: 'asc' },
    });
    const byDay = new Map<
      string,
      { revenue: Prisma.Decimal; salesCount: number }
    >();
    for (const sale of sales) {
      const day = (sale.confirmedAt ?? sale.createdAt)
        .toISOString()
        .slice(0, 10);
      const current = byDay.get(day) ?? {
        revenue: new Prisma.Decimal(0),
        salesCount: 0,
      };
      current.revenue = current.revenue.add(sale.total);
      current.salesCount += 1;
      byDay.set(day, current);
    }
    return Array.from(byDay.entries()).map(([date, value]) => ({
      date,
      revenue: value.revenue.toString(),
      salesCount: value.salesCount,
    }));
  }

  private async getRealizedExpenses(companyId: string, from: Date, to: Date) {
    const result = await this.prisma.expense.aggregate({
      where: { companyId, status: 'paid', paidAt: { gte: from, lte: to } },
      _sum: { amount: true },
    });
    return new Prisma.Decimal(result._sum.amount ?? 0);
  }

  private async getInventorySummary(companyId: string) {
    const balances = await this.prisma.stockBalance.findMany({
      where: { companyId },
      include: {
        productVariant: {
          include: { product: true, prices: LATEST_STORE_PRICE },
        },
      },
    });

    return balances.reduce((sum, balance) => {
      const costPrice = balance.productVariant.prices[0]?.costPrice ?? 0;
      return sum.add(
        new Prisma.Decimal(balance.quantityAvailable).mul(costPrice),
      );
    }, new Prisma.Decimal(0));
  }

  // Fase 3, PR-E (ADR-0021, item 4): perda do fracionamento no mês da
  // operação. A reversão não devolve a perda (a linha dela tem custo zero).
  private async getFractioningLosses(companyId: string, from: Date, to: Date) {
    const result = await this.prisma.fractioning.aggregate({
      where: { companyId, createdAt: { gte: from, lte: to } },
      _sum: { lossCost: true },
    });
    return new Prisma.Decimal(result._sum.lossCost ?? 0).toDecimalPlaces(2);
  }

  private async getOpenObligations(companyId: string) {
    const result = await this.prisma.customerAdvance.aggregate({
      where: { companyId, balance: { gt: 0 } },
      _sum: { balance: true },
    });
    return new Prisma.Decimal(result._sum.balance ?? 0);
  }

  // Fase 3, PR-E (ADR-0021, item 2; plano, seção 4, item 8): pedidos pagos a
  // entregar, por pedido e por idade (dias desde o primeiro pagamento).
  async getObligations(companyId: string, now = new Date()) {
    const advances = await this.prisma.customerAdvance.findMany({
      where: { companyId, balance: { gt: 0 } },
      select: {
        saleId: true,
        balance: true,
        sale: {
          select: {
            channel: true,
            status: true,
            total: true,
            customer: { select: { name: true } },
            items: { select: { fulfillment: true } },
            onlineOrder: {
              select: { id: true, number: true, status: true, paidAt: true },
            },
          },
        },
        movements: {
          where: { type: 'credit' },
          orderBy: { occurredAt: 'asc' },
          take: 1,
          select: { occurredAt: true },
        },
      },
    });
    const DAY = 86_400_000;
    const items = advances
      .map((advance) => {
        const paidAt = advance.movements[0]?.occurredAt ?? now;
        const ageDays = Math.max(
          0,
          Math.floor((now.getTime() - paidAt.getTime()) / DAY),
        );
        // Fase 3, PR-G (D19): encomenda paga e ainda sem mercadoria tem
        // prazo de 15 dias úteis; vencida, aparece em destaque.
        const order = advance.sale.onlineOrder;
        const waitingGoods =
          order !== null &&
          (order.status === 'paid' || order.status === 'preparing') &&
          advance.sale.items.some((item) => item.fulfillment === 'on_order');
        const backorderDueAt = waitingGoods
          ? businessDeadline(
              order.paidAt ?? paidAt,
              BACKORDER_MAX_BUSINESS_DAYS,
            )
          : null;
        return {
          saleId: advance.saleId,
          onlineOrderId: order?.id ?? null,
          onlineOrderNumber: order?.number ?? null,
          backorderDueAt,
          backorderOverdue: Boolean(backorderDueAt && backorderDueAt < now),
          channel: advance.sale.channel,
          saleStatus: advance.sale.status,
          customerName: advance.sale.customer?.name ?? null,
          total: advance.sale.total.toString(),
          balance: advance.balance.toString(),
          paidAt,
          ageDays,
        };
      })
      .sort((a, b) => b.ageDays - a.ageDays);
    const buckets = [
      { label: 'Até 7 dias', min: 0, max: 7 },
      { label: '8 a 15 dias', min: 8, max: 15 },
      { label: '16 a 30 dias', min: 16, max: 30 },
      { label: 'Mais de 30 dias', min: 31, max: Number.POSITIVE_INFINITY },
    ].map((bucket) => {
      const inBucket = items.filter(
        (item) => item.ageDays >= bucket.min && item.ageDays <= bucket.max,
      );
      return {
        label: bucket.label,
        count: inBucket.length,
        total: inBucket
          .reduce((sum, item) => sum.add(item.balance), new Prisma.Decimal(0))
          .toString(),
      };
    });
    return {
      total: items
        .reduce((sum, item) => sum.add(item.balance), new Prisma.Decimal(0))
        .toString(),
      buckets,
      overdueBackorders: items.filter((item) => item.backorderOverdue).length,
      items,
    };
  }

  // BR §10.13 regra 11: "dinheiro da loja" não inclui a conta do proprietário.
  private async getConsolidatedCashBalance(companyId: string) {
    const result = await this.prisma.financialTransaction.aggregate({
      where: { companyId, financialAccount: { kind: 'store' } },
      _sum: { amount: true },
    });
    return new Prisma.Decimal(result._sum.amount ?? 0);
  }

  // Soma (amountOriginal - amountReceived) de Receivable em aberto — sem
  // agregação nativa de subtração no Prisma, então soma em memória (volume
  // esperado é baixo, mesmo padrão de escala do resto do projeto).
  private async getReceivablesOpenBalance(companyId: string) {
    const rows = await this.prisma.receivable.findMany({
      where: { companyId, status: { in: ['pending', 'partially_received'] } },
      select: { amountOriginal: true, amountReceived: true },
    });
    return rows.reduce(
      (sum, row) =>
        sum.add(new Prisma.Decimal(row.amountOriginal).sub(row.amountReceived)),
      new Prisma.Decimal(0),
    );
  }

  private async getPayablesOpenBalance(companyId: string) {
    const rows = await this.prisma.payable.findMany({
      where: { companyId, status: { in: ['pending', 'partially_paid'] } },
      select: { amountOriginal: true, amountPaid: true },
    });
    return rows.reduce(
      (sum, row) =>
        sum.add(new Prisma.Decimal(row.amountOriginal).sub(row.amountPaid)),
      new Prisma.Decimal(0),
    );
  }
}
