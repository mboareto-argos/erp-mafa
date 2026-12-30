import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type ExternalPaymentMethod } from '@prisma/client';
import { z } from 'zod';
import type {
  ChargeRef,
  CreateChargeInput,
  CreatedCharge,
  NotificationEvent,
  NotificationRef,
  PaymentProvider,
  ProviderCredentials,
  ProviderTransaction,
} from './payment-provider';

const TIMEOUT_MS = 10_000;
const EVENTS: NotificationEvent[] = ['paid', 'settled', 'refunded'];
// Sem nome documentado para o campo do link nem para o do evento. No pagamento
// real de 22/12/2026, o evento veio em `event_type`; os outros são prevenção.
const LINK_FIELDS = ['url', 'link', 'checkout_url', 'payment_url'];
const EVENT_FIELDS = ['event_type', 'event', 'type', 'status'];

const cents = z.number().int().nonnegative();
const checkSchema = z.object({
  success: z.boolean().optional(),
  paid: z.boolean().optional(),
});
const paidSchema = z.object({
  amount: cents,
  paid_amount: cents,
  installments: z.number().int().min(1).max(12).nullish(),
  capture_method: z.enum(['pix', 'credit_card']),
});
const id = z.string().trim().min(1).max(200);
const notificationSchema = z.object({
  order_nsu: id,
  invoice_slug: id,
  transaction_nsu: id,
});

// Checkout Integrado da InfinitePay (ADR-0024;
// https://www.infinitepay.io/checkout-documentacao, lida em 22/12/2026).
@Injectable()
export class InfinitePayProvider implements PaymentProvider {
  readonly id = 'infinitepay' as const;
  private readonly logger = new Logger(InfinitePayProvider.name);
  /** Trocado só pelos testes, por um servidor local. */
  baseUrl = 'https://api.checkout.infinitepay.io';

  capabilities() {
    return {
      methods: ['pix', 'credit_card'] as ExternalPaymentMethod[],
      maxInstallments: 12,
      refundApi: false,
      signedNotifications: false,
      instantSettlement: ['pix'] as ExternalPaymentMethod[],
      sandbox: false,
    };
  }

  async createCharge(input: CreateChargeInput): Promise<CreatedCharge> {
    if (!input.credentials.apiKey)
      throw new Error('Chave da API da InfinitePay não cadastrada.');
    // Número do pedido mais um trecho da cobrança: um pedido pode ter mais de
    // um link, e o aviso precisa dizer qual deles foi pago.
    const orderNsu = `${input.orderNumber}-${input.paymentId.slice(0, 8)}`;
    const charge = {
      items: [
        {
          quantity: 1,
          price: toCents(input.amount),
          description: input.description,
        },
      ],
      order_nsu: orderNsu,
      ...(input.returnUrl ? { redirect_url: input.returnUrl } : {}),
      ...(input.notificationUrl
        ? { webhook: { url: input.notificationUrl, events: EVENTS } }
        : {}),
      options: {
        assured_installments: input.maxInstallments,
        single_payment: true,
        // Quem entrega é a loja, e o pedido já tem o endereço (ADR-0028).
        require_delivery_address: false,
        ...(input.expiresAt
          ? { valid_until: toBrasilia(input.expiresAt) }
          : {}),
      },
    };
    const body = await this.createLink(input, charge);
    const checkoutUrl = LINK_FIELDS.map((field) => body[field]).find(isHttps);
    if (!checkoutUrl)
      throw new Error(
        `A InfinitePay não devolveu o link (campos: ${fieldNames(body)}).`,
      );
    return {
      externalId: orderNsu,
      checkoutUrl,
      // Guardado na cobrança: a configuração pode mudar antes do pagamento.
      providerData: { assuredInstallments: String(input.maxInstallments) },
    };
  }

  // O contato só poupa digitação: se a InfinitePay recusar os dados, o link
  // sai sem eles. Outros erros não são tentados de novo.
  private async createLink(
    input: CreateChargeInput,
    charge: Record<string, unknown>,
  ) {
    try {
      return await this.post('/links', input.credentials, {
        ...charge,
        customer: {
          name: input.payer.name,
          email: input.payer.email,
          phone_number: toE164(input.payer.phone),
        },
      });
    } catch (error) {
      if (!(error instanceof InvalidDataError)) throw error;
      const body = await this.post('/links', input.credentials, charge);
      this.logger.warn(
        `Cobrança ${input.paymentId}: link criado sem o contato do cliente. ${error.message}`,
      );
      return body;
    }
  }

  async getTransaction(ref: ChargeRef): Promise<ProviderTransaction> {
    const { slug, transactionNsu, assuredInstallments } = ref.providerData;
    // A consulta exige os dois ids, que só chegam no aviso ou na volta do
    // cliente. Antes disso, não há o que consultar.
    if (!ref.externalId || !slug || !transactionNsu) return PENDING;
    const body = await this.post('/payment_check', ref.credentials, {
      order_nsu: ref.externalId,
      transaction_nsu: transactionNsu,
      slug,
    });
    const check = checkSchema.safeParse(body);
    if (!check.success) throw unexpected(body);
    if (check.data.success !== true || check.data.paid !== true) return PENDING;
    const paid = paidSchema.safeParse(body);
    if (!paid.success) throw unexpected(body);
    const method = paid.data.capture_method;
    const installments = paid.data.installments ?? 1;
    return {
      status: 'approved',
      chargedAmount: fromCents(paid.data.amount),
      paidAmount: fromCents(paid.data.paid_amount),
      feeAmount: null,
      feePaidByCustomer:
        method === 'credit_card' &&
        assuredInstallments !== undefined &&
        installments > Number(assuredInstallments),
      method,
      installments,
      approvedAt: null,
      settledAt: null,
      refundedAmount: new Prisma.Decimal(0),
    };
  }

  parseNotification(body: unknown): NotificationRef | null {
    const parsed = notificationSchema.safeParse(body);
    if (!parsed.success) return null;
    return {
      externalId: parsed.data.order_nsu,
      event: readEvent(body as Record<string, unknown>),
      providerData: {
        slug: parsed.data.invoice_slug,
        transactionNsu: parsed.data.transaction_nsu,
      },
    };
  }

  // As mensagens de erro vão para o log e para `last_error`: nunca levam a
  // chave, o corpo enviado nem os valores recebidos.
  private async post(
    path: string,
    credentials: ProviderCredentials,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(credentials.apiKey ? { 'X-Api-Key': credentials.apiKey } : {}),
        },
        body: JSON.stringify({
          ...(credentials.handle ? { handle: credentials.handle } : {}),
          ...payload,
        }),
        // Um redirecionamento levaria a chave para outro endereço.
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch (error) {
      throw new Error(
        error instanceof Error && error.name === 'TimeoutError'
          ? 'A InfinitePay não respondeu a tempo.'
          : 'Falha de conexão com a InfinitePay.',
      );
    }
    const body = parseObject(text);
    if (!response.ok) {
      const message = `A InfinitePay respondeu ${response.status}${errorCode(body)}.${errorHint(response.status, body)}`;
      throw response.status === 400 || response.status === 422
        ? new InvalidDataError(message)
        : new Error(message);
    }
    if (!body) throw new Error('Resposta da InfinitePay não é um JSON válido.');
    return body;
  }
}

/** A InfinitePay recusou o conteúdo enviado (400 ou 422). */
class InvalidDataError extends Error {}

const PENDING: ProviderTransaction = {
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
};

const toCents = (amount: Prisma.Decimal) => amount.mul(100).toNumber();
const fromCents = (value: number) => new Prisma.Decimal(value).div(100);

// Mesmo formato do exemplo da documentação (o Brasil não tem horário de verão).
const toBrasilia = (date: Date) =>
  `${new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 19)}-03:00`;

// O pedido guarda o WhatsApp só com dígitos (10 a 13), com ou sem o 55. O
// exemplo da documentação é "+5511999887766".
const toE164 = (digits: string) =>
  `+${digits.length > 11 ? digits : `55${digits}`}`;

const isHttps = (value: unknown): value is string =>
  typeof value === 'string' &&
  URL.canParse(value) &&
  new URL(value).protocol === 'https:';

export const fieldNames = (body: object) =>
  Object.keys(body)
    .map((key) => key.slice(0, 40))
    .slice(0, 30)
    .join(', ');

const unexpected = (body: object) =>
  new Error(
    `Resposta inesperada da consulta da InfinitePay (campos: ${fieldNames(body)}).`,
  );

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function errorCode(body: Record<string, unknown> | null) {
  const code = [body?.error, body?.code].find(
    (value): value is string =>
      typeof value === 'string' && /^[a-z_]{3,60}$/.test(value),
  );
  return code ? ` (${code})` : '';
}

// O que conferir, segundo os "Erros comuns" da documentação. O texto do
// provedor não é repetido.
function errorHint(status: number, body: Record<string, unknown> | null) {
  if (
    [body?.error, body?.code, body?.message].some(
      (value) =>
        typeof value === 'string' &&
        /external.checkout.*not.enabled/i.test(value),
    )
  )
    return ' Ligue "Habilitar checkout integrado" nas Configurações do Checkout e confira a InfiniteTag.';
  if (status === 401 || status === 403)
    return ' Confira se a InfiniteTag e a chave da API são da mesma conta.';
  return '';
}

// Aceita "settled" e formas como "payment.settled".
function readEvent(body: Record<string, unknown>): NotificationEvent | null {
  for (const field of EVENT_FIELDS) {
    const value = body[field];
    if (typeof value !== 'string') continue;
    const last = value
      .toLowerCase()
      .split(/[^a-z]+/)
      .pop();
    const event = EVENTS.find((name) => name === last);
    if (event) return event;
  }
  return null;
}
