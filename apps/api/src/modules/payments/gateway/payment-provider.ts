import type {
  ExternalPaymentMethod,
  ExternalPaymentStatus,
  PaymentProviderId,
  Prisma,
} from '@prisma/client';

// Fase 4, PR-B (ADR-0007, item 2; seção 5 do plano de integração): a porta
// do provedor de pagamento. O pedido e o financeiro só conhecem estes tipos;
// nada específico de um provedor passa daqui.

export type ProviderData = Record<string, string>;

export type ProviderCapabilities = {
  methods: ExternalPaymentMethod[];
  maxInstallments: number;
  refundApi: boolean;
  signedNotifications: boolean;
  sandbox: boolean;
};

export type CreateChargeInput = {
  paymentId: string;
  orderNumber: number;
  amount: Prisma.Decimal;
  maxInstallments: number;
  expiresAt: Date | null;
  description: string;
};

export type CreatedCharge = {
  externalId: string | null;
  checkoutUrl: string;
  providerData?: ProviderData;
};

/** O que o provedor diz da cobrança. É a única fonte do estado. */
export type ProviderTransaction = {
  status: ExternalPaymentStatus;
  /** Valor pago pelo cliente; nulo enquanto não houver pagamento. */
  paidAmount: Prisma.Decimal | null;
  /** Tarifa informada pelo provedor; nula quando ele não informa (D27). */
  feeAmount: Prisma.Decimal | null;
  method: ExternalPaymentMethod | null;
  installments: number | null;
  approvedAt: Date | null;
  settledAt: Date | null;
  refundedAmount: Prisma.Decimal;
  externalId?: string;
  providerData?: ProviderData;
};

export type ChargeRef = {
  externalId: string | null;
  providerData: ProviderData;
};

/** Aviso recebido: só diz qual cobrança consultar, nunca o estado. */
export type NotificationRef = {
  externalId: string;
  providerData?: ProviderData;
};

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  capabilities(): ProviderCapabilities;
  createCharge(input: CreateChargeInput): Promise<CreatedCharge>;
  getTransaction(ref: ChargeRef): Promise<ProviderTransaction>;
  /** Valida e lê um aviso; `null` quando inválido. */
  parseNotification(
    body: unknown,
    headers: Record<string, string | undefined>,
  ): NotificationRef | null;
}

export const PAYMENT_PROVIDERS = Symbol('PAYMENT_PROVIDERS');
