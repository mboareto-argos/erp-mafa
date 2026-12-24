import { HttpStatus, Injectable } from '@nestjs/common';
import {
  OnlineOrderActor,
  OnlineOrderStatus,
  Prisma,
  type OnlineOrder,
} from '@prisma/client';
import {
  storefrontOrderSchema,
  type StorefrontChannel,
  type StorefrontOrder,
} from '@erp-mafa/storefront-contracts';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { DeliveryService } from '../../delivery/delivery.service';
import { InventoryService } from '../../inventory/inventory.service';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { CustomerAdvancesService } from '../advances/customer-advances.service';
import { SalesService } from '../sales.service';
import { SiteSalesService } from '../site/site-sales.service';
import {
  BACKORDER_MAX_BUSINESS_DAYS,
  businessDeadline,
  deliveryWindow,
} from './business-days';
import { isValidCpf } from './cpf';

type Tx = Prisma.TransactionClient;
type Actor = { actor: OnlineOrderActor; userId?: string };

export type CreateOnlineOrderInput = {
  externalReference: string;
  customer: { name: string; email: string; whatsapp: string; cpf?: string };
  shippingAddress: {
    cep: string;
    street: string;
    number: string;
    complement?: string;
    district: string;
    city: string;
    state: string;
  };
  items: { productVariantId: string; quantity: number; unitPrice: string }[];
  gift?: { message?: string };
  marketingConsent?: boolean;
};

export type RegisterOrderPaymentInput = {
  paymentMethodId: string;
  amount: string;
  feeAmount?: string;
  reference?: string;
};

const MINUTE = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNPAID: OnlineOrderStatus[] = ['awaiting_payment', 'payment_failed'];
const EXPIRED_REASON = 'Pagamento não confirmado no prazo';

// Estados movidos pela equipe e de onde cada um pode vir (ADR-0012, item 6;
// ADR-0022, item 7).
const STAFF_TRANSITIONS: Record<
  'preparing' | 'shipped' | 'delivered',
  OnlineOrderStatus[]
> = {
  preparing: ['paid'],
  shipped: ['paid', 'preparing'],
  delivered: ['shipped'],
};

const TIMESTAMP_FIELD: Partial<
  Record<
    OnlineOrderStatus,
    'paidAt' | 'preparingAt' | 'shippedAt' | 'deliveredAt' | 'cancelledAt'
  >
> = {
  paid: 'paidAt',
  preparing: 'preparingAt',
  shipped: 'shippedAt',
  delivered: 'deliveredAt',
  cancelled: 'cancelledAt',
};

const STAFF_DETAIL = {
  sale: {
    select: {
      id: true,
      status: true,
      total: true,
      customerId: true,
      items: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          productVariantId: true,
          quantity: true,
          unitPrice: true,
          fulfillment: true,
          purchaseItemId: true,
          purchaseItem: {
            select: {
              purchaseId: true,
              purchase: {
                select: {
                  status: true,
                  supplier: { select: { name: true } },
                },
              },
            },
          },
          productVariant: {
            select: {
              skuVariant: true,
              product: { select: { name: true } },
            },
          },
        },
      },
      customerAdvance: {
        select: {
          balance: true,
          movements: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              type: true,
              amount: true,
              feeAmount: true,
              reason: true,
              reference: true,
              occurredAt: true,
            },
          },
        },
      },
    },
  },
  statusChanges: {
    orderBy: { createdAt: 'asc' },
    select: {
      fromStatus: true,
      toStatus: true,
      actor: true,
      changedBy: true,
      reason: true,
      createdAt: true,
    },
  },
} satisfies Prisma.OnlineOrderInclude;

// Fase 3, PR-F (ADR-0012; ADR-0022, itens 1, 6, 7, 9 e 10; D16, D17): o
// pedido online. Itens, preço, custo, estoque e caixa ficam na venda `site`
// (SiteSalesService, SalesService, CustomerAdvancesService); aqui ficam o
// número, a referência do canal, o retrato do cliente e da entrega e o
// ciclo de estados com histórico.
//
// Expiração preguiçosa (ADR-0012, item 7): pedido não pago e vencido é
// cancelado na próxima leitura ou escrita que passa por ele, sem depender do
// job (PR-H).
@Injectable()
export class OnlineOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly siteSales: SiteSalesService,
    private readonly sales: SalesService,
    private readonly advances: CustomerAdvancesService,
    private readonly inventory: InventoryService,
    private readonly delivery: DeliveryService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------------ canal

  async create(
    companyId: string,
    channel: { integrationClientId: string; channel: StorefrontChannel },
    input: CreateOnlineOrderInput,
    now = new Date(),
  ): Promise<StorefrontOrder> {
    if (input.customer.cpf && !isValidCpf(input.customer.cpf))
      throw new AppError(
        'INVALID_CPF',
        'CPF inválido.',
        HttpStatus.BAD_REQUEST,
        'customer.cpf',
      );
    const area = await this.delivery.servedArea(
      companyId,
      input.shippingAddress.cep,
    );
    if (!area)
      throw new AppError(
        'DELIVERY_AREA_NOT_SERVED',
        'Ainda não entregamos neste CEP.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'shippingAddress.cep',
        { cep: input.shippingAddress.cep },
      );
    await this.assertNewReference(
      companyId,
      channel.channel,
      input.externalReference,
    );

    return this.prisma.$transaction(async (tx) => {
      const customerId = await this.findOrCreateCustomer(
        tx,
        companyId,
        input.customer,
      );
      if (input.marketingConsent)
        await this.grantSiteConsent(tx, companyId, customerId, now);
      const placed = await this.siteSales.place(companyId, input.items, {
        customerId,
        now,
      });
      const company = await tx.company.findUniqueOrThrow({
        where: { id: companyId },
        select: {
          siteReservationMinutes: true,
          deliveryMinDays: true,
          deliveryMaxDays: true,
        },
      });
      const promised = deliveryWindow(
        company,
        placed.items.some((item) => item.fulfillment === 'on_order'),
      );
      const number = await this.nextNumber(tx, companyId);
      let order: OnlineOrder;
      try {
        order = await tx.onlineOrder.create({
          data: {
            companyId,
            saleId: placed.sale.id,
            integrationClientId: channel.integrationClientId,
            channel: channel.channel,
            number,
            externalReference: input.externalReference,
            customerName: input.customer.name,
            customerEmail: input.customer.email,
            customerWhatsapp: input.customer.whatsapp,
            customerCpf: input.customer.cpf,
            shippingCep: input.shippingAddress.cep,
            shippingStreet: input.shippingAddress.street,
            shippingNumber: input.shippingAddress.number,
            shippingComplement: input.shippingAddress.complement,
            shippingDistrict: input.shippingAddress.district,
            shippingCity: input.shippingAddress.city,
            shippingState: input.shippingAddress.state,
            isGift: Boolean(input.gift),
            giftMessage: input.gift?.message || null,
            deliveryMinDays: promised.minBusinessDays,
            deliveryMaxDays: promised.maxBusinessDays,
            expiresAt:
              placed.reservationExpiresAt ??
              new Date(now.getTime() + company.siteReservationMinutes * MINUTE),
          },
        });
      } catch (error) {
        // Corrida entre dois pedidos com a mesma referência: só um entra.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          throw duplicateReference();
        throw error;
      }
      await tx.onlineOrderStatusChange.create({
        data: {
          companyId,
          onlineOrderId: order.id,
          toStatus: 'awaiting_payment',
          actor: 'channel',
        },
      });
      await this.audit.record(tx, {
        companyId,
        action: 'online_order.created',
        entityType: 'online_order',
        entityId: order.id,
        afterData: {
          number,
          externalReference: input.externalReference,
          saleId: placed.sale.id,
          total: placed.sale.total.toString(),
        },
      });
      return this.toChannel(tx, order);
    });
  }

  async getForChannel(
    companyId: string,
    integrationClientId: string,
    rawNumber: string,
    now = new Date(),
  ): Promise<StorefrontOrder> {
    return this.prisma.$transaction(async (tx) => {
      let order = await this.findForChannel(
        tx,
        companyId,
        integrationClientId,
        rawNumber,
      );
      order = await this.expireIfDue(tx, order, now);
      return this.toChannel(tx, order);
    });
  }

  /** Id do pedido, só se for desta credencial (Fase 4, PR-D). */
  async idForChannel(
    companyId: string,
    integrationClientId: string,
    rawNumber: string,
  ) {
    const order = await this.prisma.$transaction((tx) =>
      this.findForChannel(tx, companyId, integrationClientId, rawNumber),
    );
    return order.id;
  }

  // Pelo canal, só o pedido ainda não pago (ADR-0022, item 9).
  async cancelByChannel(
    companyId: string,
    integrationClientId: string,
    rawNumber: string,
    reason: string | undefined,
    now = new Date(),
  ): Promise<StorefrontOrder> {
    return this.prisma.$transaction(async (tx) => {
      const found = await this.findForChannel(
        tx,
        companyId,
        integrationClientId,
        rawNumber,
      );
      let order = await this.lock(tx, found.id);
      order = await this.expireIfDue(tx, order, now);
      if (order.status === 'cancelled') return this.toChannel(tx, order);
      if (!UNPAID.includes(order.status))
        throw new AppError(
          'ORDER_CANCEL_NOT_ALLOWED',
          'Pedido pago só pode ser cancelado pela loja.',
          HttpStatus.CONFLICT,
          'status',
          { currentStatus: order.status },
        );
      order = await this.cancelUnpaid(
        tx,
        order,
        { actor: 'channel' },
        reason ?? 'Cancelado pelo cliente',
      );
      return this.toChannel(tx, order);
    });
  }

  // ----------------------------------------------------------------- equipe

  async list(
    companyId: string,
    params: { status?: OnlineOrderStatus; page: number; pageSize: number },
    now = new Date(),
  ) {
    await this.expireDue(companyId, now);
    const where: Prisma.OnlineOrderWhereInput = {
      companyId,
      ...(params.status ? { status: params.status } : {}),
    };
    const [items, total, counts] = await Promise.all([
      this.prisma.onlineOrder.findMany({
        where,
        orderBy: { number: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
        select: {
          id: true,
          number: true,
          externalReference: true,
          status: true,
          customerName: true,
          shippingCity: true,
          isGift: true,
          expiresAt: true,
          createdAt: true,
          paidAt: true,
          sale: {
            select: {
              total: true,
              items: { select: { fulfillment: true } },
            },
          },
        },
      }),
      this.prisma.onlineOrder.count({ where }),
      this.prisma.onlineOrder.groupBy({
        by: ['status'],
        where: { companyId },
        _count: { _all: true },
      }),
    ]);
    return {
      items: items.map(({ sale, ...order }) => {
        const hasOnOrderItems = sale.items.some(
          (item) => item.fulfillment === 'on_order',
        );
        const backorderDueAt = backorderDue(order, hasOnOrderItems);
        return {
          ...order,
          total: sale.total.toString(),
          itemCount: sale.items.length,
          hasOnOrderItems,
          backorderDueAt,
          backorderOverdue: Boolean(backorderDueAt && backorderDueAt < now),
        };
      }),
      total,
      page: params.page,
      pageSize: params.pageSize,
      counts: Object.fromEntries(
        counts.map((row) => [row.status, row._count._all]),
      ) as Partial<Record<OnlineOrderStatus, number>>,
    };
  }

  async get(companyId: string, id: string, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const found = await this.findById(tx, companyId, id);
      await this.expireIfDue(tx, found, now);
      return this.detail(tx, companyId, id);
    });
  }

  // D17: até o gateway, a equipe registra o pagamento recebido (um Pix, por
  // exemplo). Vira adiantamento do cliente, sem receita, e o pedido passa a
  // `paid`. O valor é o total do pedido: pagamento parcial fica para o
  // gateway.
  async registerPayment(
    tenant: CurrentTenantContext,
    id: string,
    input: RegisterOrderPaymentInput,
    now = new Date(),
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.findById(tx, tenant.companyId, id);
      let order = await this.lock(tx, id);
      if (this.isExpired(order, now))
        throw new AppError(
          'ORDER_EXPIRED',
          'O prazo de pagamento deste pedido venceu e a reserva foi liberada. Peça ao cliente para refazer o pedido.',
          HttpStatus.CONFLICT,
          'status',
          { expiresAt: order.expiresAt?.toISOString() },
        );
      if (!UNPAID.includes(order.status))
        throw invalidTransition(order.status, 'paid');
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: order.saleId },
        select: { total: true },
      });
      const open = new Prisma.Decimal(sale.total).sub(
        await this.advances.balance(tx, order.saleId),
      );
      if (!new Prisma.Decimal(input.amount).equals(open))
        throw new AppError(
          'ORDER_PAYMENT_MISMATCH',
          'O valor recebido precisa ser igual ao total do pedido.',
          HttpStatus.BAD_REQUEST,
          'amount',
          { expected: open.toString() },
        );
      await this.advances.credit(tx, {
        companyId: tenant.companyId,
        saleId: order.saleId,
        amount: input.amount,
        paymentMethodId: input.paymentMethodId,
        feeAmount: input.feeAmount,
        reference: input.reference,
        occurredAt: now,
        createdBy: tenant.userId,
      });
      order = await this.transition(
        tx,
        order,
        'paid',
        { actor: 'staff', userId: tenant.userId },
        undefined,
        { expiresAt: null },
        now,
      );
      return this.detail(tx, tenant.companyId, order.id);
    });
  }

  // Fase 4, PR-B (D31): pedido que ainda pode receber cobrança do provedor,
  // com o valor em aberto. Vencido, recusa (a expiração preguiçosa libera a
  // reserva na próxima leitura ou no job).
  async chargeable(tx: Tx, companyId: string, id: string, now = new Date()) {
    await this.findById(tx, companyId, id);
    const order = await this.lock(tx, id);
    if (this.isExpired(order, now))
      throw new AppError(
        'ORDER_EXPIRED',
        'O prazo de pagamento deste pedido venceu e a reserva foi liberada.',
        HttpStatus.CONFLICT,
        'status',
      );
    if (!UNPAID.includes(order.status))
      throw invalidTransition(order.status, 'paid');
    const sale = await tx.sale.findUniqueOrThrow({
      where: { id: order.saleId },
      select: { total: true },
    });
    const open = new Prisma.Decimal(sale.total).sub(
      await this.advances.balance(tx, order.saleId),
    );
    return { order, open };
  }

  // Fase 4, PR-B (ADR-0007, itens 3 e 8): pagamento aprovado pelo provedor,
  // já conferido pela consulta. Vira adiantamento na conta "a liquidar" da
  // forma do provedor e o pedido passa a `paid`. Não lança erro: o que
  // impede a confirmação volta como divergência, para a equipe tratar.
  async applyGatewayPayment(
    tx: Tx,
    companyId: string,
    id: string,
    payment: {
      amount: Prisma.Decimal;
      paymentMethodId: string;
      feeAmount: Prisma.Decimal;
      reference: string;
    },
    now = new Date(),
  ): Promise<
    | { ok: true; movementId: string }
    | {
        ok: false;
        reason: 'order_expired' | 'order_not_payable' | 'amount_mismatch';
      }
  > {
    await this.findById(tx, companyId, id);
    let order = await this.lock(tx, id);
    if (this.isExpired(order, now))
      return { ok: false, reason: 'order_expired' };
    if (!UNPAID.includes(order.status))
      return { ok: false, reason: 'order_not_payable' };
    const sale = await tx.sale.findUniqueOrThrow({
      where: { id: order.saleId },
      select: { total: true },
    });
    const open = new Prisma.Decimal(sale.total).sub(
      await this.advances.balance(tx, order.saleId),
    );
    if (!payment.amount.equals(open))
      return { ok: false, reason: 'amount_mismatch' };
    const movement = await this.advances.credit(tx, {
      companyId,
      saleId: order.saleId,
      amount: payment.amount,
      paymentMethodId: payment.paymentMethodId,
      feeAmount: payment.feeAmount,
      reference: payment.reference,
      occurredAt: now,
    });
    order = await this.transition(
      tx,
      order,
      'paid',
      { actor: 'system' },
      undefined,
      { expiresAt: null },
      now,
    );
    return { ok: true, movementId: movement.id };
  }

  // Recusa no provedor: o pedido fica `payment_failed` e o cliente pode
  // tentar de novo enquanto a reserva valer (ADR-0012).
  async markPaymentFailed(
    tx: Tx,
    companyId: string,
    id: string,
    reason: string,
    now = new Date(),
  ) {
    await this.findById(tx, companyId, id);
    const order = await this.lock(tx, id);
    if (order.status !== 'awaiting_payment' || this.isExpired(order, now))
      return order;
    return this.transition(
      tx,
      order,
      'payment_failed',
      { actor: 'system' },
      reason,
      {},
      now,
    );
  }

  async moveTo(
    tenant: CurrentTenantContext,
    id: string,
    target: keyof typeof STAFF_TRANSITIONS,
    now = new Date(),
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.findById(tx, tenant.companyId, id);
      let order = await this.lock(tx, id);
      order = await this.expireIfDue(tx, order, now);
      if (!STAFF_TRANSITIONS[target].includes(order.status))
        throw invalidTransition(order.status, target);
      if (target === 'shipped') {
        // Item por encomenda só sai com a mercadoria recebida e reservada
        // para o pedido (ADR-0022, item 7; PR-G).
        const pending = await tx.saleItem.count({
          where: { saleId: order.saleId, fulfillment: 'on_order' },
        });
        if (pending > 0)
          throw new AppError(
            'ORDER_ITEMS_PENDING',
            'Há item por encomenda ainda não recebido. Envie depois que a mercadoria chegar.',
            HttpStatus.CONFLICT,
            'status',
            { pendingItems: pending },
          );
        // Envio confirma a venda: receita, CMV, baixa da reserva e consumo
        // do adiantamento, sem nova entrada de caixa (ADR-0012, item 6).
        await this.sales.confirm(tenant, order.saleId, { payments: [] });
      }
      order = await this.transition(
        tx,
        order,
        target,
        { actor: 'staff', userId: tenant.userId },
        undefined,
        {},
        now,
      );
      return this.detail(tx, tenant.companyId, order.id);
    });
  }

  // Pela equipe, em qualquer estado antes de `delivered` (ADR-0022, item 9).
  // O cancelamento da venda devolve estoque e reembolsa o adiantamento.
  async cancelByStaff(
    tenant: CurrentTenantContext,
    id: string,
    input: { reason: string; reference?: string },
    now = new Date(),
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.findById(tx, tenant.companyId, id);
      let order = await this.lock(tx, id);
      order = await this.expireIfDue(tx, order, now);
      if (order.status === 'cancelled' || order.status === 'delivered')
        throw new AppError(
          'ORDER_CANCEL_NOT_ALLOWED',
          order.status === 'delivered'
            ? 'Pedido entregue não é cancelado: registre a devolução na venda.'
            : 'Este pedido já está cancelado.',
          HttpStatus.CONFLICT,
          'status',
          { currentStatus: order.status },
        );
      await this.sales.cancel(tenant, order.saleId, {
        reason: input.reason,
        reference: input.reference,
      });
      order = await this.transition(
        tx,
        order,
        'cancelled',
        { actor: 'staff', userId: tenant.userId },
        input.reason,
        { cancelReason: input.reason, expiresAt: null },
        now,
      );
      return this.detail(tx, tenant.companyId, order.id);
    });
  }

  /** A venda pertence a um pedido online? (as rotas de venda não a movem). */
  async isOnlineOrderSale(companyId: string, saleId: string) {
    if (!UUID.test(saleId)) return false;
    const order = await this.prisma.onlineOrder.findFirst({
      where: { companyId, saleId },
      select: { id: true },
    });
    return Boolean(order);
  }

  // ----------------------------------------------------------------- apoio

  /** Cancela os pedidos não pagos vencidos (lista da equipe e job). */
  async expireDue(companyId: string, now = new Date()) {
    return this.prisma.$transaction(async (tx) => {
      const due = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM online_orders
        WHERE company_id = ${companyId}::uuid
          AND status IN ('awaiting_payment', 'payment_failed')
          AND expires_at <= ${now}
        FOR UPDATE SKIP LOCKED
      `;
      for (const { id } of due) {
        const order = await tx.onlineOrder.findUniqueOrThrow({ where: { id } });
        await this.expireIfDue(tx, order, now);
      }
      return due.length;
    });
  }

  private isExpired(order: OnlineOrder, now: Date) {
    return (
      UNPAID.includes(order.status) &&
      order.expiresAt !== null &&
      order.expiresAt <= now
    );
  }

  private async expireIfDue(tx: Tx, order: OnlineOrder, now: Date) {
    if (!this.isExpired(order, now)) return order;
    return this.cancelUnpaid(
      tx,
      order,
      { actor: 'system' },
      EXPIRED_REASON,
      now,
    );
  }

  // Pedido sem pagamento: libera a reserva e cancela a venda, sem dinheiro a
  // devolver. Usado pelo canal e pela expiração, que não têm usuário.
  private async cancelUnpaid(
    tx: Tx,
    order: OnlineOrder,
    actor: Actor,
    reason: string,
    now = new Date(),
  ) {
    const sale = await tx.sale.findUniqueOrThrow({
      where: { id: order.saleId },
      select: { id: true, status: true },
    });
    if (sale.status === 'reserved')
      await this.inventory.releaseReservation(tx, {
        companyId: order.companyId,
        saleId: sale.id,
      });
    if (sale.status === 'reserved' || sale.status === 'draft') {
      await tx.sale.update({
        where: { id: sale.id },
        data: { status: 'cancelled' },
      });
      await this.audit.record(tx, {
        companyId: order.companyId,
        action: 'sale.cancelled',
        entityType: 'sale',
        entityId: sale.id,
        beforeData: { status: sale.status },
        afterData: { status: 'cancelled' },
        reason,
      });
    }
    return this.transition(
      tx,
      order,
      'cancelled',
      actor,
      reason,
      { cancelReason: reason, expiresAt: null },
      now,
    );
  }

  private async transition(
    tx: Tx,
    order: OnlineOrder,
    to: OnlineOrderStatus,
    actor: Actor,
    reason: string | undefined,
    data: Prisma.OnlineOrderUpdateInput,
    now: Date,
  ) {
    const field = TIMESTAMP_FIELD[to];
    const updated = await tx.onlineOrder.update({
      where: { id: order.id },
      data: { ...data, status: to, ...(field ? { [field]: now } : {}) },
    });
    await this.outbox.orderStatusChanged(tx, updated, order.status);
    await tx.onlineOrderStatusChange.create({
      data: {
        companyId: order.companyId,
        onlineOrderId: order.id,
        fromStatus: order.status,
        toStatus: to,
        actor: actor.actor,
        changedBy: actor.userId,
        reason,
      },
    });
    await this.audit.record(tx, {
      companyId: order.companyId,
      userId: actor.userId,
      action: 'online_order.status_changed',
      entityType: 'online_order',
      entityId: order.id,
      beforeData: { status: order.status },
      afterData: { status: to, actor: actor.actor },
      reason,
    });
    return updated;
  }

  private async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM online_orders WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.onlineOrder.findUniqueOrThrow({ where: { id } });
  }

  private async nextNumber(tx: Tx, companyId: string) {
    const [row] = await tx.$queryRaw<{ online_order_last_number: number }[]>`
      UPDATE companies
      SET online_order_last_number = online_order_last_number + 1
      WHERE id = ${companyId}::uuid
      RETURNING online_order_last_number
    `;
    return row.online_order_last_number;
  }

  private async assertNewReference(
    companyId: string,
    channel: StorefrontChannel,
    externalReference: string,
  ) {
    const existing = await this.prisma.onlineOrder.findUnique({
      where: {
        companyId_channel_externalReference: {
          companyId,
          channel,
          externalReference,
        },
      },
      select: { number: true },
    });
    if (existing) throw duplicateReference(existing.number);
  }

  // ADR-0012, item 8: e-mail, depois WhatsApp. Sem cadastro, cria um, sem
  // consentimento de marketing.
  private async findOrCreateCustomer(
    tx: Tx,
    companyId: string,
    customer: CreateOnlineOrderInput['customer'],
  ) {
    const byEmail = await tx.customer.findFirst({
      where: {
        companyId,
        deletedAt: null,
        email: { equals: customer.email, mode: 'insensitive' },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (byEmail) return byEmail.id;
    const byWhatsapp = await tx.customer.findFirst({
      where: { companyId, deletedAt: null, whatsapp: customer.whatsapp },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (byWhatsapp) return byWhatsapp.id;
    const created = await tx.customer.create({
      data: {
        companyId,
        name: customer.name,
        email: customer.email,
        whatsapp: customer.whatsapp,
      },
      select: { id: true },
    });
    await this.audit.record(tx, {
      companyId,
      action: 'customer.created',
      entityType: 'customer',
      entityId: created.id,
      afterData: { source: 'online_order' },
    });
    return created.id;
  }

  // Fase 5, PR-B (ADR-0025, item 20; BR §10.9, regra 9): caixa de ofertas
  // marcada no checkout. Um aceite vigente mantém a data e a origem.
  private async grantSiteConsent(
    tx: Tx,
    companyId: string,
    customerId: string,
    now: Date,
  ) {
    const before = await tx.customer.findUniqueOrThrow({
      where: { id: customerId },
      select: {
        marketingConsentAt: true,
        marketingConsentSource: true,
        marketingOptOutAt: true,
      },
    });
    if (before.marketingConsentAt && !before.marketingOptOutAt) return;
    await tx.customer.update({
      where: { id: customerId },
      data: {
        marketingConsentAt: now,
        marketingConsentSource: 'site',
        marketingOptOutAt: null,
      },
    });
    await this.audit.record(tx, {
      companyId,
      action: 'customer.marketing_consent_granted',
      entityType: 'customer',
      entityId: customerId,
      beforeData: {
        consentAt: before.marketingConsentAt,
        source: before.marketingConsentSource,
        optOutAt: before.marketingOptOutAt,
      },
      afterData: { consentAt: now, source: 'site', optOutAt: null },
    });
  }

  private async findForChannel(
    tx: Tx,
    companyId: string,
    integrationClientId: string,
    rawNumber: string,
  ) {
    const number = /^\d{1,9}$/.test(rawNumber) ? Number(rawNumber) : NaN;
    const order = Number.isFinite(number)
      ? await tx.onlineOrder.findFirst({
          where: { companyId, number, integrationClientId },
        })
      : null;
    if (!order) throw orderNotFound();
    return order;
  }

  private async findById(tx: Tx, companyId: string, id: string) {
    const order = UUID.test(id)
      ? await tx.onlineOrder.findFirst({ where: { id, companyId } })
      : null;
    if (!order) throw orderNotFound();
    return order;
  }

  private async toChannel(tx: Tx, order: OnlineOrder) {
    const [sale, company] = await Promise.all([
      tx.sale.findUniqueOrThrow({
        where: { id: order.saleId },
        select: {
          total: true,
          items: {
            orderBy: { createdAt: 'asc' },
            select: {
              productVariantId: true,
              quantity: true,
              unitPrice: true,
              fulfillment: true,
            },
          },
        },
      }),
      tx.company.findUniqueOrThrow({
        where: { id: order.companyId },
        select: { deliveryMinDays: true, deliveryMaxDays: true },
      }),
    ]);
    // Pedido anterior à Fase 5 não guardou o prazo prometido.
    const delivery =
      order.deliveryMinDays !== null && order.deliveryMaxDays !== null
        ? {
            minBusinessDays: order.deliveryMinDays,
            maxBusinessDays: order.deliveryMaxDays,
          }
        : deliveryWindow(
            company,
            sale.items.some((item) => item.fulfillment === 'on_order'),
          );
    const iso = (value: Date | null) => value?.toISOString() ?? null;
    return storefrontOrderSchema.parse({
      number: order.number,
      externalReference: order.externalReference,
      status: order.status,
      total: sale.total.toFixed(2),
      createdAt: order.createdAt.toISOString(),
      expiresAt: iso(order.expiresAt),
      paidAt: iso(order.paidAt),
      shippedAt: iso(order.shippedAt),
      deliveredAt: iso(order.deliveredAt),
      cancelledAt: iso(order.cancelledAt),
      items: sale.items.map((item) => ({
        productVariantId: item.productVariantId,
        quantity: item.quantity.toNumber(),
        unitPrice: item.unitPrice.toFixed(2),
        fulfillment: item.fulfillment ?? 'reserved',
      })),
      gift: order.isGift,
      delivery: {
        city: order.shippingCity,
        state: order.shippingState,
        ...delivery,
      },
    });
  }

  private async detail(tx: Tx, companyId: string, id: string) {
    const order = await tx.onlineOrder.findFirstOrThrow({
      where: { id, companyId },
      include: STAFF_DETAIL,
    });
    const userIds = [
      ...new Set(
        order.statusChanges
          .map((change) => change.changedBy)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const users = userIds.length
      ? await tx.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];
    const { sale, statusChanges, ...rest } = order;
    return {
      ...rest,
      sale: {
        id: sale.id,
        status: sale.status,
        total: sale.total.toString(),
        customerId: sale.customerId,
        items: sale.items.map((item) => ({
          id: item.id,
          productVariantId: item.productVariantId,
          name: item.productVariant.product.name,
          variant: item.productVariant.skuVariant,
          quantity: item.quantity.toString(),
          unitPrice: item.unitPrice.toString(),
          fulfillment: item.fulfillment,
          purchaseItemId: item.purchaseItemId,
          purchase: item.purchaseItem
            ? {
                id: item.purchaseItem.purchaseId,
                status: item.purchaseItem.purchase.status,
                supplierName: item.purchaseItem.purchase.supplier?.name ?? null,
              }
            : null,
        })),
      },
      backorderDueAt: backorderDue(
        rest,
        sale.items.some((item) => item.fulfillment === 'on_order'),
      ),
      advance: {
        balance: (sale.customerAdvance?.balance ?? 0).toString(),
        movements: (sale.customerAdvance?.movements ?? []).map((movement) => ({
          ...movement,
          amount: movement.amount.toString(),
          feeAmount: movement.feeAmount.toString(),
        })),
      },
      history: statusChanges.map((change) => ({
        ...change,
        changedByName:
          users.find((user) => user.id === change.changedBy)?.name ?? null,
      })),
    };
  }
}

// D19: encomenda paga e ainda sem mercadoria tem prazo de 15 dias úteis.
function backorderDue(
  order: { status: OnlineOrderStatus; paidAt: Date | null },
  hasOnOrderItems: boolean,
) {
  if (!hasOnOrderItems || !order.paidAt) return null;
  if (order.status !== 'paid' && order.status !== 'preparing') return null;
  return businessDeadline(order.paidAt, BACKORDER_MAX_BUSINESS_DAYS);
}

function orderNotFound() {
  return new AppError(
    'ORDER_NOT_FOUND',
    'Pedido não encontrado.',
    HttpStatus.NOT_FOUND,
  );
}

function duplicateReference(number?: number) {
  return new AppError(
    'ORDER_ALREADY_EXISTS',
    'Já existe um pedido com esta referência.',
    HttpStatus.CONFLICT,
    'externalReference',
    number ? { number } : undefined,
  );
}

function invalidTransition(from: OnlineOrderStatus, to: OnlineOrderStatus) {
  return new AppError(
    'INVALID_ORDER_TRANSITION',
    'O pedido não pode ir para este estado agora.',
    HttpStatus.CONFLICT,
    'status',
    { from, to },
  );
}
