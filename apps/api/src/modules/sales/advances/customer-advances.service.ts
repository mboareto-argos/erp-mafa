import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { CashFlowService } from '../../cash-flow/cash-flow.service';

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);

// Fase 3, PR-E (ADR-0021, itens 2 e 3; ADR-0014): adiantamento do cliente.
// - crédito: o pagamento recebido antes da venda entra no caixa (líquido da
//   tarifa, origem `customer_advance`) e vira obrigação de entrega; a tarifa
//   é despesa do período da aprovação;
// - consumo: na confirmação, a venda nasce quitada, sem nova entrada de caixa;
// - reembolso: antes da confirmação reduz a obrigação; depois, devolve o que
//   foi consumido. Saída de caixa de origem `customer_refund`.
// Nada disso é receita, nem aparece em "quem me deve". O saldo nunca fica
// negativo: toda baixa é um UPDATE condicional.
@Injectable()
export class CustomerAdvancesService {
  constructor(
    private readonly cashFlow: CashFlowService,
    private readonly audit: AuditService,
  ) {}

  async credit(
    tx: Tx,
    params: {
      companyId: string;
      saleId: string;
      amount: Prisma.Decimal.Value;
      paymentMethodId: string;
      // Tarifa informada pelo provedor; sem ela, a da forma de pagamento.
      feeAmount?: Prisma.Decimal.Value;
      reference?: string;
      occurredAt?: Date;
      createdBy?: string;
    },
  ) {
    const amount = new Prisma.Decimal(params.amount);
    const sale = await tx.sale.findFirst({
      where: { id: params.saleId, companyId: params.companyId },
      select: { id: true, status: true, total: true },
    });
    if (!sale)
      throw new AppError(
        'SALE_NOT_FOUND',
        'Venda não encontrada.',
        HttpStatus.NOT_FOUND,
      );
    if (sale.status !== 'draft' && sale.status !== 'reserved')
      throw new AppError(
        'ADVANCE_NOT_ALLOWED',
        'O adiantamento só vale para venda ainda não confirmada.',
        HttpStatus.CONFLICT,
        'status',
        { currentStatus: sale.status },
      );
    const method = await tx.paymentMethod.findFirst({
      where: { id: params.paymentMethodId, companyId: params.companyId },
    });
    if (!method)
      throw new AppError(
        'INVALID_PAYMENT_METHOD',
        'Forma de pagamento inválida.',
        HttpStatus.BAD_REQUEST,
        'paymentMethodId',
      );
    // O dinheiro do adiantamento está no caixa (ADR-0021): sem conta, não há
    // onde registrá-lo.
    if (!method.financialAccountId)
      throw new AppError(
        'PAYMENT_METHOD_WITHOUT_ACCOUNT',
        'Vincule uma conta financeira a esta forma de pagamento antes de registrar o pagamento.',
        HttpStatus.BAD_REQUEST,
        'paymentMethodId',
      );
    const fee =
      params.feeAmount !== undefined
        ? new Prisma.Decimal(params.feeAmount)
        : amount
            .mul(method.feeRate ?? 0)
            .div(100)
            .add(method.feeFixed ?? 0)
            .toDecimalPlaces(2);
    if (fee.isNegative() || fee.greaterThan(amount))
      throw new AppError(
        'INVALID_FEE',
        'A tarifa precisa ficar entre zero e o valor pago.',
        HttpStatus.BAD_REQUEST,
        'feeAmount',
      );

    const advance = await this.ensure(tx, params.companyId, sale.id);
    // Nunca recebe mais que o total da venda menos o que já está em aberto.
    const open = new Prisma.Decimal(sale.total).sub(advance.balance);
    if (amount.greaterThan(open))
      throw new AppError(
        'ADVANCE_EXCEEDS_TOTAL',
        'O pagamento passa do total da venda.',
        HttpStatus.CONFLICT,
        'amount',
        { total: sale.total.toString(), open: open.toString() },
      );

    const movement = await tx.customerAdvanceMovement.create({
      data: {
        companyId: params.companyId,
        customerAdvanceId: advance.id,
        type: 'credit',
        amount,
        feeAmount: fee,
        financialAccountId: method.financialAccountId,
        paymentMethodId: method.id,
        reference: params.reference,
        occurredAt: params.occurredAt ?? new Date(),
        createdBy: params.createdBy,
      },
    });
    await tx.customerAdvance.update({
      where: { id: advance.id },
      data: { balance: { increment: amount } },
    });
    await this.cashFlow.recordTransaction(tx, {
      companyId: params.companyId,
      financialAccountId: method.financialAccountId,
      type: 'in',
      amount: amount.sub(fee),
      originType: 'customer_advance',
      originId: movement.id,
      description: 'Adiantamento do cliente',
      occurredAt: movement.occurredAt,
      createdBy: params.createdBy,
    });
    // Pago, a reserva do pedido deixa de expirar (ADR-0022, item 3).
    await tx.stockReservation.updateMany({
      where: {
        companyId: params.companyId,
        saleId: sale.id,
        status: 'active',
        expiresAt: { gt: new Date() },
      },
      data: { expiresAt: null },
    });
    await this.audit.record(tx, {
      companyId: params.companyId,
      userId: params.createdBy,
      action: 'customer_advance.credited',
      entityType: 'sale',
      entityId: sale.id,
      afterData: {
        movementId: movement.id,
        amount: amount.toString(),
        feeAmount: fee.toString(),
        reference: params.reference ?? null,
      },
    });
    return movement;
  }

  // Na confirmação: usa o saldo até o total da venda. Devolve o valor usado.
  async consume(
    tx: Tx,
    params: {
      companyId: string;
      saleId: string;
      upTo: Prisma.Decimal.Value;
      createdBy?: string;
    },
  ) {
    const advance = await tx.customerAdvance.findUnique({
      where: { saleId: params.saleId },
    });
    if (!advance || advance.balance.lessThanOrEqualTo(0)) return ZERO;
    const amount = Prisma.Decimal.min(advance.balance, params.upTo);
    if (amount.lessThanOrEqualTo(0)) return ZERO;
    await this.decrement(tx, advance.id, amount);
    await tx.customerAdvanceMovement.create({
      data: {
        companyId: params.companyId,
        customerAdvanceId: advance.id,
        type: 'consume',
        amount,
        createdBy: params.createdBy,
      },
    });
    return amount;
  }

  // Saldo em aberto da venda (obrigação de entrega).
  async balance(tx: Tx, saleId: string) {
    const advance = await tx.customerAdvance.findUnique({ where: { saleId } });
    return advance?.balance ?? ZERO;
  }

  // Quanto do adiantamento já foi consumido pela venda e ainda não voltou ao
  // cliente.
  async refundableConsumed(tx: Tx, saleId: string) {
    const advance = await tx.customerAdvance.findUnique({
      where: { saleId },
      include: {
        movements: {
          where: { type: { in: ['consume', 'refund_after_sale'] } },
          select: { type: true, amount: true },
        },
      },
    });
    if (!advance) return ZERO;
    return advance.movements.reduce(
      (sum, movement) =>
        movement.type === 'consume'
          ? sum.add(movement.amount)
          : sum.sub(movement.amount),
      ZERO,
    );
  }

  // Reembolso (ADR-0014): antes da confirmação reduz a obrigação; depois,
  // devolve o valor consumido. A saída sai da conta em que o dinheiro entrou.
  async refund(
    tx: Tx,
    params: {
      companyId: string;
      saleId: string;
      amount: Prisma.Decimal.Value;
      afterSale: boolean;
      reason: string;
      reference?: string;
      createdBy?: string;
    },
  ) {
    const amount = new Prisma.Decimal(params.amount);
    if (amount.lessThanOrEqualTo(0))
      throw new AppError(
        'INVALID_REFUND_AMOUNT',
        'Informe um valor de reembolso maior que zero.',
        HttpStatus.BAD_REQUEST,
        'amount',
      );
    const advance = await tx.customerAdvance.findUnique({
      where: { saleId: params.saleId },
      include: {
        movements: {
          where: { type: 'credit' },
          orderBy: { occurredAt: 'desc' },
          take: 1,
        },
      },
    });
    const credit = advance?.movements[0];
    if (!advance || !credit?.financialAccountId)
      throw new AppError(
        'ADVANCE_NOT_FOUND',
        'Esta venda não tem pagamento antecipado para reembolsar.',
        HttpStatus.CONFLICT,
      );
    if (params.afterSale) {
      const available = await this.refundableConsumed(tx, params.saleId);
      if (amount.greaterThan(available)) throw refundExceeds(available);
    } else {
      await this.decrement(tx, advance.id, amount);
    }
    // ADR-0014, item 4: se o provedor já liquidou, o dinheiro saiu da conta "a
    // liquidar" e o reembolso sai da conta de destino.
    const settled = await tx.externalPayment.findUnique({
      where: { advanceMovementId: credit.id },
      select: { settlementTransferId: true },
    });
    const transfer = settled?.settlementTransferId
      ? await tx.transfer.findUniqueOrThrow({
          where: { id: settled.settlementTransferId },
          select: { toAccountId: true },
        })
      : null;
    const financialAccountId =
      transfer?.toAccountId ?? credit.financialAccountId;
    const movement = await tx.customerAdvanceMovement.create({
      data: {
        companyId: params.companyId,
        customerAdvanceId: advance.id,
        type: params.afterSale ? 'refund_after_sale' : 'refund',
        amount,
        financialAccountId,
        reason: params.reason,
        reference: params.reference,
        createdBy: params.createdBy,
      },
    });
    await this.cashFlow.recordTransaction(tx, {
      companyId: params.companyId,
      financialAccountId,
      type: 'out',
      amount: amount.negated(),
      originType: 'customer_refund',
      originId: movement.id,
      description: `Reembolso ao cliente: ${params.reason}`,
      createdBy: params.createdBy,
    });
    await this.audit.record(tx, {
      companyId: params.companyId,
      userId: params.createdBy,
      action: 'customer_advance.refunded',
      entityType: 'sale',
      entityId: params.saleId,
      afterData: {
        movementId: movement.id,
        amount: amount.toString(),
        afterSale: params.afterSale,
        reference: params.reference ?? null,
      },
      reason: params.reason,
    });
    return movement;
  }

  private async ensure(tx: Tx, companyId: string, saleId: string) {
    return tx.customerAdvance.upsert({
      where: { saleId },
      create: { companyId, saleId },
      update: {},
    });
  }

  private async decrement(tx: Tx, advanceId: string, amount: Prisma.Decimal) {
    const result = await tx.customerAdvance.updateMany({
      where: { id: advanceId, balance: { gte: amount } },
      data: { balance: { decrement: amount } },
    });
    if (result.count === 0) {
      const current = await tx.customerAdvance.findUniqueOrThrow({
        where: { id: advanceId },
      });
      throw refundExceeds(current.balance);
    }
  }
}

function refundExceeds(available: Prisma.Decimal) {
  return new AppError(
    'REFUND_EXCEEDS_PAID',
    'O valor passa do que o cliente ainda tem a receber.',
    HttpStatus.CONFLICT,
    'amount',
    { available: available.toString() },
  );
}
