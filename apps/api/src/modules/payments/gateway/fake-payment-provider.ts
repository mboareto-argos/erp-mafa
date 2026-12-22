import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, type ExternalPaymentMethod } from '@prisma/client';
import type {
  ChargeRef,
  CreateChargeInput,
  CreatedCharge,
  NotificationRef,
  PaymentProvider,
  ProviderTransaction,
} from './payment-provider';

type FakeCharge = CreateChargeInput & { tx: ProviderTransaction };

// Provedor falso, em memória, para os testes de contrato (ADR-0007): o
// teste decide o que o "provedor" responde. Nunca é registrado em produção.
@Injectable()
export class FakePaymentProvider implements PaymentProvider {
  readonly id = 'fake' as const;
  private readonly charges = new Map<string, FakeCharge>();
  /** Quando definido, a próxima criação de cobrança falha com este erro. */
  failNextCreate: Error | null = null;

  capabilities() {
    return {
      methods: ['pix', 'credit_card'] as ExternalPaymentMethod[],
      maxInstallments: 12,
      refundApi: false,
      signedNotifications: false,
      instantSettlement: [],
      sandbox: true,
    };
  }

  createCharge(input: CreateChargeInput): Promise<CreatedCharge> {
    if (this.failNextCreate) {
      const error = this.failNextCreate;
      this.failNextCreate = null;
      return Promise.reject(error);
    }
    const externalId = `fake_${randomUUID()}`;
    this.charges.set(externalId, {
      ...input,
      tx: {
        status: 'pending',
        chargedAmount: null,
        paidAmount: null,
        feeAmount: null,
        feePaidByCustomer: false,
        method: null,
        installments: null,
        approvedAt: null,
        settledAt: null,
        refundedAmount: new Prisma.Decimal(0),
      },
    });
    return Promise.resolve({
      externalId,
      checkoutUrl: `https://pagar.example.test/${externalId}`,
      providerData: { orderNumber: String(input.orderNumber) },
    });
  }

  getTransaction(ref: ChargeRef): Promise<ProviderTransaction> {
    const charge = ref.externalId ? this.charges.get(ref.externalId) : null;
    if (!charge) return Promise.reject(new Error('Cobrança não encontrada.'));
    return Promise.resolve({ ...charge.tx });
  }

  parseNotification(body: unknown): NotificationRef | null {
    const id = (body as { id?: unknown } | null)?.id;
    return typeof id === 'string' && this.charges.has(id)
      ? { externalId: id, event: null }
      : null;
  }

  // ---------------------------------------------------- controle do teste

  lastCharge(): (FakeCharge & { externalId: string }) | undefined {
    const entries = [...this.charges.entries()];
    const last = entries[entries.length - 1];
    return last ? { externalId: last[0], ...last[1] } : undefined;
  }

  approve(
    externalId: string,
    params: {
      amount: Prisma.Decimal.Value;
      method?: ExternalPaymentMethod;
      installments?: number;
      fee?: Prisma.Decimal.Value | null;
      at?: Date;
    },
  ) {
    this.update(externalId, {
      status: 'approved',
      paidAmount: new Prisma.Decimal(params.amount),
      feeAmount:
        params.fee === undefined || params.fee === null
          ? null
          : new Prisma.Decimal(params.fee),
      method: params.method ?? 'pix',
      installments: params.installments ?? 1,
      approvedAt: params.at ?? new Date(),
    });
  }

  refuse(externalId: string) {
    this.update(externalId, { status: 'refused' });
  }

  expire(externalId: string) {
    this.update(externalId, { status: 'expired' });
  }

  settle(externalId: string, at = new Date()) {
    this.update(externalId, { settledAt: at });
  }

  refund(externalId: string, amount: Prisma.Decimal.Value, full: boolean) {
    this.update(externalId, {
      status: full ? 'refunded' : 'partially_refunded',
      refundedAmount: new Prisma.Decimal(amount),
    });
  }

  private update(externalId: string, patch: Partial<ProviderTransaction>) {
    const charge = this.charges.get(externalId);
    if (!charge) throw new Error(`Cobrança falsa ${externalId} não existe.`);
    charge.tx = { ...charge.tx, ...patch };
  }
}
