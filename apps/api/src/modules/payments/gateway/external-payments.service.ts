import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  type ExternalPayment,
  type PaymentProviderAccount,
  type PaymentProviderId,
} from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { TransfersService } from '../../cash-flow/transfers/transfers.service';
import { OnlineOrdersService } from '../../sales/orders/online-orders.service';
import {
  estimateFee,
  feeScheduleSchema,
  missingInstallments,
} from './fee-schedule';
import {
  PAYMENT_PROVIDERS,
  type PaymentProvider,
  type ProviderData,
  type ProviderTransaction,
} from './payment-provider';

type Tx = Prisma.TransactionClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Estados em que o dinheiro do cliente chegou ao provedor em algum momento.
const PAID_STATES = new Set([
  'approved',
  'refunded',
  'partially_refunded',
  'chargeback',
]);

export type ConfigureProviderInput = {
  provider: PaymentProviderId;
  /** Sem valor, mantém a atual ou cria a conta "a liquidar" e a forma. */
  paymentMethodId?: string;
  settlementAccountId: string;
  feeSchedule: unknown;
  maxInstallments: number;
  active?: boolean;
  /** InfinitePay: InfiniteTag e chave da API. Sem valor, mantém o atual. */
  handle?: string;
  apiKey?: string;
};

// Fase 4, PR-B e PR-C (ADR-0007, ADR-0024; D24, D27 e D31): cobrança do
// pedido online no provedor, confirmação pela consulta e liquidação.
//
// Regras:
// - o estado vem sempre de `getTransaction`, nunca de um aviso (ADR-0007,
//   item 5); a consulta fica fora da transação do banco, e o efeito é
//   aplicado com a cobrança travada, comparando com o que já foi gravado;
// - cada efeito (adiantamento, transição, liquidação) acontece uma vez só:
//   `advance_movement_id` e `settlement_transfer_id` são únicos;
// - a exceção é o aviso de liquidação do cartão, que a consulta não informa:
//   só vale para cobrança já confirmada (ADR-0024, item 7);
// - o que impede a confirmação (valor diferente, pedido vencido ou já pago)
//   vira `divergence`, sem erro e sem dinheiro no adiantamento.
@Injectable()
export class ExternalPaymentsService {
  private readonly logger = new Logger(ExternalPaymentsService.name);
  private readonly providers: Map<PaymentProviderId, PaymentProvider>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OnlineOrdersService,
    private readonly transfers: TransfersService,
    private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDERS) providers: PaymentProvider[],
  ) {
    this.providers = new Map(providers.map((p) => [p.id, p]));
  }

  // ------------------------------------------------------ configuração

  /** Provedor da empresa (D23: um só). As telas chegam no PR-D. */
  async configure(
    companyId: string,
    input: ConfigureProviderInput,
    userId?: string,
  ) {
    const feeSchedule = feeScheduleSchema.safeParse(input.feeSchedule);
    if (!feeSchedule.success)
      throw new AppError(
        'INVALID_FEE_SCHEDULE',
        'A tabela de tarifas está incompleta ou inválida.',
        HttpStatus.BAD_REQUEST,
        'feeSchedule',
      );
    if (
      !Number.isInteger(input.maxInstallments) ||
      input.maxInstallments < 1 ||
      input.maxInstallments > 12
    )
      throw new AppError(
        'INVALID_INSTALLMENTS',
        'O parcelamento vai de 1 a 12 vezes.',
        HttpStatus.BAD_REQUEST,
        'maxInstallments',
      );
    if (missingInstallments(feeSchedule.data, input.maxInstallments).length > 0)
      throw new AppError(
        'INVALID_FEE_SCHEDULE',
        'Informe a taxa de cada parcela que a loja vai pagar.',
        HttpStatus.BAD_REQUEST,
        'feeSchedule',
      );
    const handle = input.handle?.trim().replace(/^\$/, '');
    const apiKey = input.apiKey?.trim();
    if (handle !== undefined && !/^[\w.-]{1,60}$/.test(handle))
      throw new AppError(
        'INVALID_PROVIDER_CREDENTIALS',
        'InfiniteTag inválida.',
        HttpStatus.BAD_REQUEST,
        'handle',
      );
    if (apiKey !== undefined && !/^[\x21-\x7e]{8,200}$/.test(apiKey))
      throw new AppError(
        'INVALID_PROVIDER_CREDENTIALS',
        'Chave da API inválida.',
        HttpStatus.BAD_REQUEST,
        'apiKey',
      );
    return this.prisma.withTenant(companyId, async () => {
      const key = {
        companyId_provider: { companyId, provider: input.provider },
      };
      const current = await this.prisma.paymentProviderAccount.findUnique({
        where: key,
      });
      const active = input.active ?? true;
      if (
        input.provider === 'infinitepay' &&
        active &&
        !((handle ?? current?.handle) && (apiKey ?? current?.apiKey))
      )
        throw new AppError(
          'INVALID_PROVIDER_CREDENTIALS',
          'Informe a InfiniteTag e a chave da API da InfinitePay.',
          HttpStatus.BAD_REQUEST,
          'apiKey',
        );
      const settlement = await this.prisma.financialAccount.findFirst({
        where: {
          id: input.settlementAccountId,
          companyId,
          deletedAt: null,
          status: 'active',
          kind: 'store',
        },
      });
      if (!settlement)
        throw new AppError(
          'INVALID_FINANCIAL_ACCOUNT',
          'Conta de destino da liquidação inválida.',
          HttpStatus.BAD_REQUEST,
          'settlementAccountId',
        );
      const methodId = input.paymentMethodId ?? current?.paymentMethodId;
      const method = methodId
        ? await this.prisma.paymentMethod.findFirst({
            where: { id: methodId, companyId, deletedAt: null },
          })
        : await this.createProviderMethod(companyId, input.provider, userId);
      if (!method?.financialAccountId)
        throw new AppError(
          'PAYMENT_METHOD_WITHOUT_ACCOUNT',
          'Escolha uma forma de pagamento ligada à conta "a liquidar" do provedor.',
          HttpStatus.BAD_REQUEST,
          'paymentMethodId',
        );
      if (settlement.id === method.financialAccountId)
        throw new AppError(
          'SETTLEMENT_ACCOUNT_SAME_AS_PROVIDER',
          'A liquidação precisa ir para outra conta, não para a conta "a liquidar".',
          HttpStatus.BAD_REQUEST,
          'settlementAccountId',
        );
      const data = {
        ...(handle !== undefined ? { handle } : {}),
        ...(apiKey !== undefined ? { apiKey } : {}),
        paymentMethodId: method.id,
        settlementAccountId: settlement.id,
        feeSchedule: feeSchedule.data,
        maxInstallments: input.maxInstallments,
        active,
      };
      const account = await this.prisma.paymentProviderAccount.upsert({
        where: key,
        create: {
          companyId,
          provider: input.provider,
          webhookToken: randomBytes(32).toString('base64url'),
          ...data,
        },
        update: data,
      });
      await this.audit.record(this.prisma, {
        companyId,
        userId,
        action: 'payment_provider.configured',
        entityType: 'payment_provider_account',
        entityId: account.id,
        afterData: {
          provider: account.provider,
          paymentMethodId: account.paymentMethodId,
          settlementAccountId: account.settlementAccountId,
          maxInstallments: account.maxInstallments,
          active: account.active,
          // Só se a chave mudou, nunca o valor.
          apiKeyChanged: apiKey !== undefined,
        },
      });
      return toPublicAccount(account);
    });
  }

  /** Configuração atual, sem os segredos; nulo se ainda não existe. */
  async configuration(companyId: string, provider: PaymentProviderId) {
    return this.prisma.withTenant(companyId, async () => {
      const account = await this.prisma.paymentProviderAccount.findUnique({
        where: { companyId_provider: { companyId, provider } },
        include: {
          paymentMethod: {
            select: { financialAccount: { select: { name: true } } },
          },
        },
      });
      if (!account) return null;
      const { paymentMethod, ...rest } = account;
      return {
        ...toPublicAccount(rest),
        toSettleAccountName: paymentMethod.financialAccount?.name ?? null,
      };
    });
  }

  // Conta própria para o dinheiro que ainda não caiu. A forma nasce inativa:
  // a equipe não a escolhe numa venda, só o provedor a usa.
  private async createProviderMethod(
    companyId: string,
    provider: PaymentProviderId,
    userId?: string,
  ) {
    const label = provider === 'infinitepay' ? 'InfinitePay' : provider;
    const account = await this.prisma.financialAccount.create({
      data: { companyId, name: `${label} a liquidar`, createdBy: userId },
    });
    return this.prisma.paymentMethod.create({
      data: {
        companyId,
        type: 'other',
        name: `${label} (site)`,
        status: 'inactive',
        financialAccountId: account.id,
        createdBy: userId,
      },
    });
  }

  // ------------------------------------------------------------ cobrança

  /**
   * Cobrança do pedido no provedor. Reaproveita a pendente que ainda vale;
   * a nova vence junto com a reserva do pedido (D31).
   */
  async startCharge(
    companyId: string,
    orderId: string,
    now = new Date(),
    returnUrl: string | null = null,
  ) {
    const prepared = await this.prisma.withTenant(companyId, async () => {
      const account = await this.activeAccount(companyId);
      const { order, open } = await this.orders.chargeable(
        this.prisma,
        companyId,
        orderId,
        now,
      );
      const current = await this.prisma.externalPayment.findFirst({
        where: { companyId, onlineOrderId: order.id, status: 'pending' },
      });
      if (current?.checkoutUrl && current.amount.equals(open))
        return { reuse: current, payment: null };
      // A pendente antiga (valor mudou ou sem link) deixa de valer.
      if (current)
        await this.prisma.externalPayment.update({
          where: { id: current.id },
          data: {
            status: 'expired',
            lastError: 'Substituída por outra cobrança.',
          },
        });
      const payment = await this.prisma.externalPayment.create({
        data: {
          companyId,
          provider: account.provider,
          onlineOrderId: order.id,
          saleId: order.saleId,
          amount: open,
          expiresAt: order.expiresAt,
        },
      });
      return {
        reuse: null,
        payment,
        account,
        orderNumber: order.number,
        payer: {
          name: order.customerName,
          email: order.customerEmail,
          phone: order.customerWhatsapp,
        },
      };
    });
    if (prepared.reuse) return this.toCharge(prepared.reuse);

    const { payment, account, orderNumber, payer } = prepared;
    const provider = this.provider(account.provider);
    try {
      const created = await provider.createCharge({
        credentials: account,
        notificationUrl: this.notificationUrl(account),
        returnUrl,
        paymentId: payment.id,
        orderNumber,
        amount: payment.amount,
        maxInstallments: Math.min(
          account.maxInstallments,
          provider.capabilities().maxInstallments,
        ),
        expiresAt: payment.expiresAt,
        description: `Pedido ${orderNumber}`,
        payer,
      });
      const saved = await this.prisma.withTenant(companyId, () =>
        this.prisma.externalPayment.update({
          where: { id: payment.id },
          data: {
            externalId: created.externalId,
            checkoutUrl: created.checkoutUrl,
            providerData: created.providerData ?? {},
          },
        }),
      );
      return this.toCharge(saved);
    } catch (error) {
      const message = describe(error);
      await this.prisma.withTenant(companyId, () =>
        this.prisma.externalPayment.update({
          where: { id: payment.id },
          data: { status: 'refused', lastError: message },
        }),
      );
      this.logger.error(
        `Cobrança ${payment.id} não criada no provedor ${account.provider}: ${message}`,
      );
      throw new AppError(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        'Não foi possível criar a cobrança agora. Tente de novo em instantes.',
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  // ---------------------------------------------------------- consulta

  /**
   * Pagamentos do pedido, do mais novo para o mais antigo. `refundReview`
   * compara o estorno avisado pelo provedor com o reembolso do ERP (D26).
   */
  listForOrder(companyId: string, orderId: string) {
    return this.prisma.withTenant(companyId, async () => {
      const payments = await this.prisma.externalPayment.findMany({
        where: { companyId, onlineOrderId: orderId },
        orderBy: { createdAt: 'desc' },
      });
      const refunds = payments.length
        ? await this.prisma.customerAdvanceMovement.count({
            where: {
              companyId,
              customerAdvance: { saleId: payments[0].saleId },
              type: { in: ['refund', 'refund_after_sale'] },
            },
          })
        : 0;
      return payments.map((payment) => ({
        ...payment,
        refundReview: refundReview(payment, refunds > 0),
      }));
    });
  }

  /** Acha a cobrança pelo id do provedor (aviso recebido, PR-C). */
  findByExternalId(
    companyId: string,
    provider: PaymentProviderId,
    externalId: string,
  ) {
    return this.prisma.withTenant(companyId, () =>
      this.prisma.externalPayment.findUnique({
        where: {
          companyId_provider_externalId: { companyId, provider, externalId },
        },
      }),
    );
  }

  /**
   * Consulta o provedor e aplica o que mudou. É o único caminho para o
   * dinheiro do provedor entrar no ERP; repetir não gera novo efeito.
   *
   * `refs`: ids da transação vindos do aviso ou da volta do cliente. Só são
   * gravados quando a consulta confirma o pagamento com eles.
   */
  async sync(
    companyId: string,
    paymentId: string,
    now = new Date(),
    refs: ProviderData = {},
  ) {
    const { payment, account } = await this.prisma.withTenant(
      companyId,
      async () => {
        const payment = UUID.test(paymentId)
          ? await this.prisma.externalPayment.findFirst({
              where: { id: paymentId, companyId },
            })
          : null;
        const account = payment
          ? await this.prisma.paymentProviderAccount.findUnique({
              where: {
                companyId_provider: { companyId, provider: payment.provider },
              },
            })
          : null;
        return { payment, account };
      },
    );
    if (!payment)
      throw new AppError(
        'PAYMENT_NOT_FOUND',
        'Pagamento não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    if (!payment.externalId && !payment.checkoutUrl) return payment;

    const providerData = {
      ...((payment.providerData ?? {}) as ProviderData),
      ...refs,
    };
    const snapshot = await this.provider(payment.provider).getTransaction({
      credentials: account ?? { handle: null, apiKey: null },
      externalId: payment.externalId,
      providerData,
    });

    return this.prisma.withTenant(companyId, async () => {
      // Mesma ordem de travas da criação da cobrança: pedido, depois cobrança.
      await this.prisma
        .$queryRaw`SELECT id FROM online_orders WHERE id = ${payment.onlineOrderId}::uuid FOR UPDATE`;
      await this.prisma
        .$queryRaw`SELECT id FROM external_payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
      const locked = await this.prisma.externalPayment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      const firstApproval =
        PAID_STATES.has(snapshot.status) && !locked.approvedAt;
      const applied = await this.apply(this.prisma, locked, snapshot, now);
      return firstApproval && Object.keys(refs).length > 0
        ? this.prisma.externalPayment.update({
            where: { id: applied.id },
            data: { providerData },
          })
        : applied;
    });
  }

  /**
   * Aviso de liquidação ou de estorno (ADR-0024, itens 7 e 8). Só tem efeito
   * em cobrança já confirmada pela consulta, e uma vez só. O estorno apenas
   * marca a cobrança para conferência: nenhum dinheiro se move no ERP.
   */
  async applyNotice(
    companyId: string,
    paymentId: string,
    event: 'settled' | 'refunded',
    now = new Date(),
  ) {
    return this.prisma.withTenant(companyId, async () => {
      await this.prisma
        .$queryRaw`SELECT id FROM external_payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
      const payment = await this.prisma.externalPayment.findFirstOrThrow({
        where: { id: paymentId, companyId },
      });
      if (!payment.approvedAt) return payment;
      if (event === 'settled')
        return payment.advanceMovementId && !payment.settlementTransferId
          ? this.settle(this.prisma, payment, now)
          : payment;
      if (payment.refundNotifiedAt) return payment;
      const updated = await this.prisma.externalPayment.update({
        where: { id: payment.id },
        data: { refundNotifiedAt: now },
      });
      await this.audit.record(this.prisma, {
        companyId,
        action: 'external_payment.refund_notified',
        entityType: 'external_payment',
        entityId: payment.id,
        afterData: { refundNotifiedAt: now.toISOString() },
      });
      return updated;
    });
  }

  private async apply(
    tx: Tx,
    payment: ExternalPayment,
    snapshot: ProviderTransaction,
    now: Date,
  ) {
    let current = payment;
    const paid = PAID_STATES.has(snapshot.status);

    if (paid && !current.approvedAt)
      current = await this.approve(tx, current, snapshot, now);
    else if (
      current.status === 'pending' &&
      (snapshot.status === 'refused' || snapshot.status === 'expired')
    ) {
      current = await tx.externalPayment.update({
        where: { id: current.id },
        data: { status: snapshot.status },
      });
      if (snapshot.status === 'refused')
        await this.orders.markPaymentFailed(
          tx,
          current.companyId,
          current.onlineOrderId,
          'Pagamento recusado pelo provedor',
          now,
        );
    }

    // Pix cai na hora: liquida junto com a aprovação (ADR-0024, item 7).
    const instant =
      current.method !== null &&
      this.provider(current.provider)
        .capabilities()
        .instantSettlement.includes(current.method);
    const settledAt =
      snapshot.settledAt ?? (instant ? current.approvedAt : null);
    if (settledAt && current.advanceMovementId && !current.settlementTransferId)
      current = await this.settle(tx, current, settledAt);

    // Estorno e contestação: aqui só o registro. O reembolso do pedido é
    // feito pela equipe (D26, ADR-0014); a conferência dos dois é do PR-C.
    if (
      current.approvedAt &&
      (snapshot.status !== current.status ||
        !snapshot.refundedAmount.equals(current.refundedAmount)) &&
      snapshot.status !== 'pending' &&
      snapshot.status !== 'approved'
    ) {
      current = await tx.externalPayment.update({
        where: { id: current.id },
        data: {
          status: snapshot.status,
          refundedAmount: snapshot.refundedAmount,
        },
      });
      await this.audit.record(tx, {
        companyId: current.companyId,
        action: 'external_payment.status_changed',
        entityType: 'external_payment',
        entityId: current.id,
        beforeData: { status: payment.status },
        afterData: {
          status: current.status,
          refundedAmount: current.refundedAmount.toString(),
        },
      });
    }
    return current;
  }

  private async approve(
    tx: Tx,
    payment: ExternalPayment,
    snapshot: ProviderTransaction,
    now: Date,
  ) {
    const account = await tx.paymentProviderAccount.findUniqueOrThrow({
      where: {
        companyId_provider: {
          companyId: payment.companyId,
          provider: payment.provider,
        },
      },
    });
    // ADR-0024, item 4: o cobrado precisa ser o do pedido. O pago pode passar
    // dele, quando a taxa do parcelamento é do cliente, e a diferença não
    // entra no ERP.
    const paidAmount = snapshot.paidAmount ?? payment.amount;
    const charged = snapshot.chargedAmount ?? paidAmount;
    const estimated = snapshot.feePaidByCustomer
      ? new Prisma.Decimal(0)
      : estimateFee(
          feeScheduleSchema.parse(account.feeSchedule),
          snapshot.method,
          snapshot.installments,
          charged,
        );
    const fee = snapshot.feeAmount ?? estimated ?? new Prisma.Decimal(0);
    const feeEstimated = snapshot.feeAmount === null;

    let divergence: string | null = null;
    let advanceMovementId: string | null = null;
    if (!charged.equals(payment.amount) || paidAmount.lessThan(charged))
      divergence = 'amount_mismatch';
    else if (fee.greaterThan(charged)) divergence = 'invalid_fee';
    else {
      const result = await this.orders.applyGatewayPayment(
        tx,
        payment.companyId,
        payment.onlineOrderId,
        {
          amount: charged,
          paymentMethodId: account.paymentMethodId,
          feeAmount: fee,
          reference: `${payment.provider}:${payment.externalId ?? payment.id}`,
        },
        now,
      );
      if (result.ok) advanceMovementId = result.movementId;
      else divergence = result.reason;
    }

    const updated = await tx.externalPayment.update({
      where: { id: payment.id },
      data: {
        status: 'approved',
        approvedAt: snapshot.approvedAt ?? now,
        method: snapshot.method,
        installments: snapshot.installments,
        paidAmount,
        feeAmount: fee,
        feeEstimated,
        netAmount: charged.sub(fee),
        advanceMovementId,
        divergence,
      },
    });
    await this.audit.record(tx, {
      companyId: payment.companyId,
      action: divergence
        ? 'external_payment.divergence'
        : 'external_payment.approved',
      entityType: 'external_payment',
      entityId: payment.id,
      beforeData: { status: payment.status },
      afterData: {
        status: 'approved',
        chargedAmount: charged.toString(),
        paidAmount: paidAmount.toString(),
        expected: payment.amount.toString(),
        feeAmount: fee.toString(),
        feeEstimated,
        divergence,
      },
    });
    if (divergence)
      // Dinheiro no provedor sem pedido confirmado: a equipe precisa agir.
      this.logger.warn(
        `Pagamento ${payment.id} aprovado com divergência (${divergence}); pedido não confirmado.`,
      );
    return updated;
  }

  /** Cartão aprovado cujo dinheiro ainda não caiu, do mais antigo ao novo. */
  async toSettle(companyId: string) {
    return this.prisma.withTenant(companyId, async () => {
      const payments = await this.prisma.externalPayment.findMany({
        where: {
          companyId,
          advanceMovementId: { not: null },
          settlementTransferId: null,
        },
        include: { onlineOrder: { select: { number: true } } },
        orderBy: { approvedAt: 'asc' },
      });
      const items = await Promise.all(
        payments.map(async (payment) => ({
          id: payment.id,
          orderNumber: payment.onlineOrder.number,
          approvedAt: payment.approvedAt,
          installments: payment.installments,
          // Acima de 6x a taxa é do cliente: não há estimativa.
          feeEstimated: payment.feeEstimated && !payment.feeAmount?.isZero(),
          amount: await this.amountToSettle(this.prisma, payment),
        })),
      );
      const open = items.filter((item) => item.amount.greaterThan(0));
      return {
        total: Prisma.Decimal.sum(0, ...open.map((i) => i.amount)).toFixed(2),
        items: open.map((item) => ({
          ...item,
          amount: item.amount.toFixed(2),
        })),
      };
    });
  }

  /** Pagamentos que pedem ação da equipe: divergência ou estorno sem par. */
  async needingReview(companyId: string) {
    return this.prisma.withTenant(companyId, async () => {
      const payments = await this.prisma.externalPayment.findMany({
        where: {
          companyId,
          approvedAt: { not: null },
          OR: [
            { divergence: { not: null }, refundNotifiedAt: null },
            { advanceMovementId: { not: null } },
          ],
        },
        include: { onlineOrder: { select: { number: true } } },
        orderBy: { approvedAt: 'desc' },
      });
      const refunded = await this.refundedSales(
        companyId,
        payments.map((payment) => payment.saleId),
      );
      return payments
        .map((payment) => ({
          id: payment.id,
          orderId: payment.onlineOrderId,
          orderNumber: payment.onlineOrder.number,
          paidAmount: payment.paidAmount?.toFixed(2) ?? null,
          divergence: payment.divergence,
          refundReview: refundReview(payment, refunded.has(payment.saleId)),
        }))
        .filter(
          (item) =>
            item.divergence !== null ||
            item.refundReview === 'missing_in_erp' ||
            item.refundReview === 'missing_in_provider',
        );
    });
  }

  /** A equipe viu o dinheiro cair e o aviso não veio (ADR-0024, item 7). */
  async settleByStaff(
    companyId: string,
    userId: string,
    paymentId: string,
    now = new Date(),
  ) {
    return this.prisma.withTenant(companyId, async () => {
      const payment = await this.lockPayment(companyId, paymentId);
      if (payment.settlementTransferId) return { ok: true };
      if (!payment.advanceMovementId)
        throw new AppError(
          'PAYMENT_NOT_SETTLEABLE',
          'Este pagamento não foi confirmado no pedido, então não há valor a liberar.',
          HttpStatus.CONFLICT,
        );
      const settled = await this.settle(this.prisma, payment, now, userId);
      if (!settled.settlementTransferId)
        throw new AppError(
          'NOTHING_TO_SETTLE',
          'O valor deste pagamento já foi reembolsado.',
          HttpStatus.CONFLICT,
        );
      return { ok: true };
    });
  }

  /**
   * A equipe estornou pelo app do provedor (D26). Vale para o pagamento
   * divergente e para o reembolso já registrado no ERP. Não move dinheiro.
   */
  async confirmRefundByStaff(
    companyId: string,
    userId: string,
    paymentId: string,
    now = new Date(),
  ) {
    return this.prisma.withTenant(companyId, async () => {
      const payment = await this.lockPayment(companyId, paymentId);
      if (payment.refundNotifiedAt) return { ok: true };
      const refunded = await this.refundedSales(companyId, [payment.saleId]);
      if (
        !payment.approvedAt ||
        (!payment.divergence && !refunded.has(payment.saleId))
      )
        throw new AppError(
          'REFUND_NOT_EXPECTED',
          'Cancele o pedido antes: o reembolso precisa estar registrado no ERP.',
          HttpStatus.CONFLICT,
        );
      await this.prisma.externalPayment.update({
        where: { id: payment.id },
        data: { refundNotifiedAt: now },
      });
      await this.audit.record(this.prisma, {
        companyId,
        userId,
        action: 'external_payment.refund_confirmed',
        entityType: 'external_payment',
        entityId: payment.id,
        afterData: { refundNotifiedAt: now.toISOString() },
      });
      return { ok: true };
    });
  }

  private async lockPayment(companyId: string, paymentId: string) {
    if (UUID.test(paymentId))
      await this.prisma
        .$queryRaw`SELECT id FROM external_payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    const payment = UUID.test(paymentId)
      ? await this.prisma.externalPayment.findFirst({
          where: { id: paymentId, companyId },
        })
      : null;
    if (!payment)
      throw new AppError(
        'PAYMENT_NOT_FOUND',
        'Pagamento não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    return payment;
  }

  private async refundedSales(companyId: string, saleIds: string[]) {
    const refunds = await this.prisma.customerAdvanceMovement.findMany({
      where: {
        companyId,
        customerAdvance: { saleId: { in: saleIds } },
        type: { in: ['refund', 'refund_after_sale'] },
      },
      select: { customerAdvance: { select: { saleId: true } } },
    });
    return new Set(refunds.map((refund) => refund.customerAdvance.saleId));
  }

  /** Só o que a tela usa: sem ids do provedor nem link. */
  private toStaff(payment: ExternalPayment, refundedInErp: boolean) {
    return {
      id: payment.id,
      status: payment.status,
      method: payment.method,
      installments: payment.installments,
      amount: payment.amount.toFixed(2),
      paidAmount: payment.paidAmount?.toFixed(2) ?? null,
      feeAmount: payment.feeAmount?.toFixed(2) ?? null,
      feeEstimated: payment.feeEstimated,
      netAmount: payment.netAmount?.toFixed(2) ?? null,
      divergence: payment.divergence,
      lastError: payment.lastError,
      createdAt: payment.createdAt,
      expiresAt: payment.expiresAt,
      approvedAt: payment.approvedAt,
      settledAt: payment.settledAt,
      refundNotifiedAt: payment.refundNotifiedAt,
      awaitingSettlement:
        payment.advanceMovementId !== null &&
        payment.settlementTransferId === null,
      refundReview: refundReview(payment, refundedInErp),
    };
  }

  async listForStaff(companyId: string, orderId: string) {
    if (!UUID.test(orderId)) return [];
    return this.prisma.withTenant(companyId, async () => {
      const payments = await this.prisma.externalPayment.findMany({
        where: { companyId, onlineOrderId: orderId },
        orderBy: { createdAt: 'desc' },
      });
      const refunded = await this.refundedSales(
        companyId,
        payments.map((payment) => payment.saleId),
      );
      return Promise.all(
        payments.map(async (payment) => {
          const view = this.toStaff(payment, refunded.has(payment.saleId));
          return view.awaitingSettlement &&
            (await this.amountToSettle(this.prisma, payment)).lessThanOrEqualTo(
              0,
            )
            ? { ...view, awaitingSettlement: false }
            : view;
        }),
      );
    });
  }

  // O que o provedor ainda vai depositar: o líquido menos o que já foi
  // reembolsado enquanto o dinheiro estava "a liquidar".
  private async amountToSettle(tx: Tx, payment: ExternalPayment) {
    const credit = await tx.customerAdvanceMovement.findUniqueOrThrow({
      where: { id: payment.advanceMovementId! },
      select: { customerAdvanceId: true, financialAccountId: true },
    });
    const refunds = await tx.customerAdvanceMovement.aggregate({
      where: {
        customerAdvanceId: credit.customerAdvanceId,
        financialAccountId: credit.financialAccountId,
        type: { in: ['refund', 'refund_after_sale'] },
      },
      _sum: { amount: true },
    });
    return payment.netAmount!.sub(refunds._sum.amount ?? 0);
  }

  // Liquidação (ADR-0007, item 3): o líquido sai da conta "a liquidar" e
  // entra no banco, sem receita nem despesa. Só para o que virou
  // adiantamento: o divergente não entrou na conta "a liquidar".
  // Já reembolsado por inteiro, não há o que transferir.
  private async settle(
    tx: Tx,
    payment: ExternalPayment,
    settledAt: Date,
    userId?: string,
  ): Promise<ExternalPayment> {
    const amount = await this.amountToSettle(tx, payment);
    if (amount.lessThanOrEqualTo(0)) return payment;
    const account = await tx.paymentProviderAccount.findUniqueOrThrow({
      where: {
        companyId_provider: {
          companyId: payment.companyId,
          provider: payment.provider,
        },
      },
      include: { paymentMethod: { select: { financialAccountId: true } } },
    });
    const movement = await tx.customerAdvanceMovement.findUniqueOrThrow({
      where: { id: payment.advanceMovementId! },
      select: { financialAccountId: true },
    });
    // A conta onde o dinheiro entrou, mesmo que a forma tenha mudado depois.
    const fromAccountId =
      movement.financialAccountId ?? account.paymentMethod.financialAccountId!;
    const transfer = await this.transfers.record(tx, {
      companyId: payment.companyId,
      fromAccountId,
      toAccountId: account.settlementAccountId,
      amount,
      userId,
      reason: `Liquidação ${payment.provider} ${payment.externalId ?? payment.id}`,
      occurredAt: settledAt,
    });
    return tx.externalPayment.update({
      where: { id: payment.id },
      data: { settledAt, settlementTransferId: transfer.id },
    });
  }

  // ------------------------------------------------------------ apoio

  private async activeAccount(
    companyId: string,
  ): Promise<PaymentProviderAccount> {
    const account = await this.prisma.paymentProviderAccount.findFirst({
      where: {
        companyId,
        active: true,
        provider: { in: [...this.providers.keys()] },
      },
      orderBy: { updatedAt: 'desc' },
    });
    if (!account)
      throw new AppError(
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
        'O pagamento online ainda não está configurado.',
        HttpStatus.CONFLICT,
      );
    return account;
  }

  // Provedor real sem endereço de aviso não cobra: o pagamento chegaria sem o
  // ERP saber. O falso, dos testes, não precisa dele.
  private notificationUrl(account: PaymentProviderAccount) {
    const base = process.env.API_PUBLIC_URL?.trim().replace(/\/+$/, '');
    if (!base || !account.webhookToken) {
      if (account.provider === 'fake') return null;
      throw new Error('API_PUBLIC_URL não configurada para receber avisos.');
    }
    if (!base.startsWith('https://') && process.env.NODE_ENV === 'production')
      throw new Error('API_PUBLIC_URL precisa ser https://.');
    return `${base}/api/v1/payment-notifications/${account.provider}/${account.companyId}/${account.webhookToken}`;
  }

  private provider(id: PaymentProviderId) {
    const provider = this.providers.get(id);
    if (!provider)
      throw new AppError(
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
        'O provedor de pagamento não está disponível.',
        HttpStatus.CONFLICT,
      );
    return provider;
  }

  private toCharge(payment: ExternalPayment) {
    return {
      id: payment.id,
      provider: payment.provider,
      checkoutUrl: payment.checkoutUrl!,
      amount: payment.amount.toFixed(2),
      expiresAt: payment.expiresAt?.toISOString() ?? null,
    };
  }
}

export type RefundReview =
  'none' | 'missing_in_erp' | 'missing_in_provider' | 'ok';

function refundReview(
  payment: ExternalPayment,
  refundedInErp: boolean,
): RefundReview {
  const notified = payment.refundNotifiedAt !== null;
  // Divergente não virou adiantamento: não há reembolso a registrar no ERP.
  if (!payment.advanceMovementId) return notified ? 'ok' : 'none';
  if (notified) return refundedInErp ? 'ok' : 'missing_in_erp';
  return refundedInErp ? 'missing_in_provider' : 'none';
}

/** Conta do provedor sem os segredos. */
function toPublicAccount(account: PaymentProviderAccount) {
  const { apiKey, webhookToken, ...rest } = account;
  return {
    ...rest,
    hasApiKey: apiKey !== null,
    hasWebhookToken: webhookToken !== null,
  };
}

function describe(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}
