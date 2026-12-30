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
  /** Meios em que o dinheiro cai na aprovação, sem aviso de liquidação. */
  instantSettlement: ExternalPaymentMethod[];
  sandbox: boolean;
};

/** Segredos da conta da empresa no provedor. Nunca em log nem em erro. */
export type ProviderCredentials = {
  handle: string | null;
  apiKey: string | null;
};

export type CreateChargeInput = {
  credentials: ProviderCredentials;
  /** Endereço do aviso, com o token da empresa (D25); nulo sem aviso. */
  notificationUrl: string | null;
  /** Para onde o cliente volta depois de pagar. */
  returnUrl: string | null;
  paymentId: string;
  orderNumber: number;
  amount: Prisma.Decimal;
  /** Até quantas parcelas a loja paga a taxa (D28). */
  maxInstallments: number;
  expiresAt: Date | null;
  description: string;
  /** Só o contato, para a página já vir preenchida. Nunca endereço ou CPF. */
  payer: { name: string; email: string; phone: string };
};

export type CreatedCharge = {
  externalId: string | null;
  checkoutUrl: string;
  providerData?: ProviderData;
};

/** O que o provedor diz da cobrança. É a única fonte do estado. */
export type ProviderTransaction = {
  status: ExternalPaymentStatus;
  /** Valor cobrado, que precisa ser o do pedido (ADR-0024, item 4). */
  chargedAmount: Prisma.Decimal | null;
  /**
   * Valor pago pelo cliente; nulo enquanto não houver pagamento. Passa do
   * cobrado quando a taxa do parcelamento é dele.
   */
  paidAmount: Prisma.Decimal | null;
  /** Tarifa informada pelo provedor; nula quando ele não informa (D27). */
  feeAmount: Prisma.Decimal | null;
  /** A taxa desta venda é do cliente: a loja recebe o valor cobrado. */
  feePaidByCustomer: boolean;
  method: ExternalPaymentMethod | null;
  installments: number | null;
  approvedAt: Date | null;
  settledAt: Date | null;
  refundedAmount: Prisma.Decimal;
  externalId?: string;
  providerData?: ProviderData;
};

export type ChargeRef = {
  credentials: ProviderCredentials;
  externalId: string | null;
  providerData: ProviderData;
};

export type NotificationEvent = 'paid' | 'settled' | 'refunded';

/**
 * Aviso recebido: diz qual cobrança consultar, nunca que ela foi paga. O
 * evento só vale para liquidação e estorno de cobrança já confirmada pela
 * consulta (ADR-0024, itens 7 e 8); nulo quando o provedor não o informa.
 */
export type NotificationRef = {
  externalId: string;
  event: NotificationEvent | null;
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
