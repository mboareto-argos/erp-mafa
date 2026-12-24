import { z } from 'zod';

// Contratos da API de canal (ADR-0008). Este pacote é a única coisa que o
// ERP e o e-commerce compartilham em código (ADR-0015): nada de tipos
// internos do ERP aqui, só o que sai pela porta /api/v1/storefront.

// Escopos mínimos do ADR-0008, decisão 4. Cada rota de canal declara o seu.
export const STOREFRONT_SCOPES = [
  'catalog:read',
  'orders:read',
  'orders:write',
  'payments:write',
] as const;
export type StorefrontScope = (typeof STOREFRONT_SCOPES)[number];

export const STOREFRONT_CHANNELS = ['site'] as const;
export type StorefrontChannel = (typeof STOREFRONT_CHANNELS)[number];

// Formato da credencial: mfs_<prefixo>_<segredo>. O prefixo é público e
// localiza a credencial; o segredo só aparece uma vez, na criação.
export const CREDENTIAL_PATTERN = /^mfs_([A-Za-z0-9]{12})_([A-Za-z0-9_-]{43})$/;

// GET /api/v1/storefront/ping (escopo catalog:read): confirma que a
// credencial funciona. Lista fechada de campos, sem dado interno.
export const storefrontPingResponseSchema = z.object({
  ok: z.literal(true),
  company: z.object({ name: z.string() }),
  channel: z.enum(STOREFRONT_CHANNELS),
  serverTime: z.string().datetime(),
});
export type StorefrontPingResponse = z.infer<
  typeof storefrontPingResponseSchema
>;

// Formato de erro da API (TA-API-001), igual para canal e equipe.
export const storefrontErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    field: z.string().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type StorefrontError = z.infer<typeof storefrontErrorSchema>;

// ---------------------------------------------------------------------------
// Catálogo do canal (Fase 2, PR-F; ADR-0008, decisão 5; ADR-0009; ADR-0019).
// Todos os objetos são `strict`: a API valida a própria resposta com estes
// esquemas, então um campo fora da lista (custo, margem, fornecedor, saldo)
// derruba a resposta em vez de vazar. Sem saldo de estoque nesta fase (D10);
// a disponibilidade por estado chega na Fase 3 (K2).

export const STOREFRONT_VARIANT_TYPES = [
  'frasco',
  'decant',
  'splash',
  'spray',
  'locao',
] as const;

export const STOREFRONT_GENDERS = [
  'masculino',
  'feminino',
  'compartilhavel',
] as const;

export const STOREFRONT_IMAGE_ROLES = [
  'frasco',
  'ambiente_claro',
  'ambiente_escuro',
] as const;

export const STOREFRONT_REFERENCE_TYPES = [
  'inspiracao_documentada',
  'similaridade_validada',
  'caracteristicas_compartilhadas',
] as const;

// Valores em dinheiro e volume saem como texto decimal ("259.9"), sem float.
const decimalText = z.string().regex(/^-?\d+(\.\d+)?$/);

const term = z.object({ code: z.string(), name: z.string() }).strict();

export const storefrontImageSchema = z
  .object({
    url: z.string(),
    role: z.enum(STOREFRONT_IMAGE_ROLES),
    alt: z.string().nullable(),
  })
  .strict();

// Preço do site: o próprio da variação, se houver; senão o da loja (ADR-0018).
export const STOREFRONT_AVAILABILITY = [
  'available',
  'on_order',
  'unavailable',
] as const;
export type StorefrontAvailability = (typeof STOREFRONT_AVAILABILITY)[number];

// Prazo em dias úteis depois da confirmação do pagamento.
const deliveryDays = z
  .object({
    minBusinessDays: z.number().int().positive(),
    maxBusinessDays: z.number().int().positive(),
  })
  .strict();

export const storefrontVariantSchema = z
  .object({
    id: z.string().uuid(),
    sku: z.string(),
    type: z.enum(STOREFRONT_VARIANT_TYPES).nullable(),
    volumeMl: decimalText.nullable(),
    // Preço final do site: o da promoção válida, senão o próprio do site,
    // senão o da loja (ADR-0018).
    price: decimalText,
    // Fase 3, PR-C (ADR-0018, itens 3 e 5): só durante promoção válida e com
    // desconto real. É o menor preço praticado no site nos 30 dias antes do
    // início, calculado pelo ERP. Nulo: o site não mostra "de/por".
    referencePrice: decimalText.nullable(),
    promotionEndsAt: z.string().datetime().nullable(),
    // Fase 3, PR-D (ADR-0022, item 4; K2): só o estado, nunca o saldo.
    // `on_order`: sem unidade livre, vendida por encomenda.
    availability: z.enum(STOREFRONT_AVAILABILITY),
    // Fase 5, PR-B (D19): prazo desta variação hoje, maior na encomenda. Nulo
    // quando indisponível. O prazo que vale é o que o pedido responde.
    delivery: deliveryDays.nullable(),
    // Limite de unidades desta variação num pedido (D14).
    maxPerOrder: z.number().int().positive(),
  })
  .strict();

export const storefrontProductSummarySchema = z
  .object({
    slug: z.string(),
    name: z.string(),
    arabicName: z.string().nullable(),
    brand: z.string().nullable(),
    line: z.string().nullable(),
    gender: z.enum(STOREFRONT_GENDERS).nullable(),
    shortDescription: z.string(),
    featured: z.boolean(),
    image: storefrontImageSchema.nullable(),
    // Só com a ficha olfativa aprovada; senão null.
    family: term.nullable(),
    variants: z.array(storefrontVariantSchema),
  })
  .strict();
export type StorefrontProductSummary = z.infer<
  typeof storefrontProductSummarySchema
>;

export const storefrontCatalogResponseSchema = z
  .object({ items: z.array(storefrontProductSummarySchema) })
  .strict();
export type StorefrontCatalogResponse = z.infer<
  typeof storefrontCatalogResponseSchema
>;

const noteSchema = z
  .object({
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    color: z.string().nullable(),
  })
  .strict();

// Ficha olfativa: só sai aprovada. As referências a marcas de terceiros só
// saem com a liberação da empresa ligada (ADR-0019, item 6); senão, [].
export const storefrontOlfactoryProfileSchema = z
  .object({
    family: term
      .extend({ description: z.string().nullable() })
      .strict()
      .nullable(),
    fixation: z.number().int().min(1).max(5).nullable(),
    projection: z.number().int().min(1).max(5).nullable(),
    notesUndisclosed: z.boolean(),
    notes: z
      .object({
        saida: z.array(noteSchema),
        coracao: z.array(noteSchema),
        fundo: z.array(noteSchema),
      })
      .strict(),
    accords: z.array(term.extend({ weight: z.number().int() }).strict()),
    axes: z.array(
      term
        .extend({ description: z.string().nullable(), value: z.number().int() })
        .strict(),
    ),
    contexts: z.array(
      term
        .extend({ group: z.string().nullable(), score: z.number().int() })
        .strict(),
    ),
    sensations: z.array(
      term.extend({ description: z.string().nullable() }).strict(),
    ),
    editorial: z
      .object({
        tagline: z.string().nullable(),
        story: z.string().nullable(),
        persona: z.string().nullable(),
        journey: z
          .object({
            top: z.string().nullable(),
            heart: z.string().nullable(),
            base: z.string().nullable(),
          })
          .strict(),
        ifItWere: z
          .object({
            fabric: z.string().nullable(),
            hour: z.string().nullable(),
            place: z.string().nullable(),
            sound: z.string().nullable(),
          })
          .strict(),
        auraColors: z.array(z.string()),
      })
      .strict(),
    references: z.array(
      z
        .object({
          type: z.enum(STOREFRONT_REFERENCE_TYPES),
          name: z.string(),
          brand: z.string().nullable(),
          comment: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();
export type StorefrontOlfactoryProfile = z.infer<
  typeof storefrontOlfactoryProfileSchema
>;

export const storefrontProductDetailSchema = storefrontProductSummarySchema
  .extend({
    longDescription: z.string().nullable(),
    images: z.array(storefrontImageSchema),
    olfactory: storefrontOlfactoryProfileSchema.nullable(),
  })
  .strict();
export type StorefrontProductDetail = z.infer<
  typeof storefrontProductDetailSchema
>;

// Fase 5, PR-B: GET /api/v1/storefront/catalog/olfactory-profiles (escopo
// catalog:read). Ficha aprovada de cada produto que está na lista do catálogo,
// numa consulta só, para filtros, consultor, comparação e explorador.
export const storefrontOlfactoryProfilesResponseSchema = z
  .object({
    items: z.array(
      z
        .object({
          slug: z.string(),
          olfactory: storefrontOlfactoryProfileSchema,
        })
        .strict(),
    ),
  })
  .strict();
export type StorefrontOlfactoryProfilesResponse = z.infer<
  typeof storefrontOlfactoryProfilesResponseSchema
>;

// ---------------------------------------------------------------------------
// Entrega (Fase 3, PR-B; ADR-0011). GET /api/v1/storefront/delivery/check
// ?cep=00000000 (escopo catalog:read). Entrega grátis na área atendida: a
// resposta diz se o CEP é atendido e o prazo, em dias úteis após a
// confirmação do pagamento. Nunca traz custo logístico nem a lista de faixas.

export const storefrontDeliveryCheckResponseSchema = z
  .object({
    cep: z.string().regex(/^\d{8}$/),
    served: z.boolean(),
    city: z.string().nullable(),
    state: z.string().length(2).nullable(),
    minBusinessDays: z.number().int().positive(),
    maxBusinessDays: z.number().int().positive(),
  })
  .strict();
export type StorefrontDeliveryCheckResponse = z.infer<
  typeof storefrontDeliveryCheckResponseSchema
>;

// ---------------------------------------------------------------------------
// Pedido online (Fase 3, PR-F; ADR-0012; ADR-0022, itens 1, 2, 9 e 10).
// POST /api/v1/storefront/orders (orders:write, Idempotency-Key obrigatório),
// GET /api/v1/storefront/orders/:number (orders:read) e
// POST /api/v1/storefront/orders/:number/cancel (orders:write, só não pago).
// O canal manda o preço que mostrou; o ERP recalcula e recusa divergência
// (PRICE_CHANGED). Nunca manda desconto, custo nem frete.

export const STOREFRONT_ORDER_STATUSES = [
  'awaiting_payment',
  'paid',
  'payment_failed',
  'preparing',
  'shipped',
  'delivered',
  'cancelled',
] as const;
export type StorefrontOrderStatus = (typeof STOREFRONT_ORDER_STATUSES)[number];

const decimalString = z.string().regex(/^\d+(\.\d{1,2})?$/);

/** Tamanho máximo da mensagem do cartão de presente (D41). */
export const GIFT_MESSAGE_MAX_LENGTH = 200;

export const storefrontCreateOrderRequestSchema = z
  .object({
    externalReference: z.string().trim().min(1).max(100),
    customer: z
      .object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().toLowerCase().email().max(200),
        whatsapp: z
          .string()
          .transform((value) => value.replace(/\D/g, ''))
          .pipe(z.string().regex(/^\d{10,13}$/)),
        cpf: z
          .string()
          .transform((value) => value.replace(/\D/g, ''))
          .pipe(z.string().regex(/^\d{11}$/))
          .optional(),
      })
      .strict(),
    shippingAddress: z
      .object({
        cep: z
          .string()
          .transform((value) => value.replace(/\D/g, ''))
          .pipe(z.string().regex(/^\d{8}$/)),
        street: z.string().trim().min(2).max(200),
        number: z.string().trim().min(1).max(20),
        complement: z.string().trim().max(100).optional(),
        district: z.string().trim().min(2).max(100),
        city: z.string().trim().min(2).max(100),
        state: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/),
      })
      .strict(),
    items: z
      .array(
        z
          .object({
            productVariantId: z.string().uuid(),
            quantity: z.number().int().positive(),
            unitPrice: decimalString,
          })
          .strict(),
      )
      .min(1)
      .max(50),
    // Fase 5, PR-B (D41): presente sem custo, com caixa sem preço. A mensagem
    // do cartão é opcional; vazia equivale a cartão sem mensagem.
    gift: z
      .object({
        message: z.string().trim().max(GIFT_MESSAGE_MAX_LENGTH).optional(),
      })
      .strict()
      .optional(),
    // Fase 5, PR-B (D44; ADR-0025, item 20): a caixa de ofertas foi marcada.
    // `false` ou ausente não altera um consentimento que já existe.
    marketingConsent: z.boolean().optional(),
  })
  .strict();
export type StorefrontCreateOrderRequest = z.input<
  typeof storefrontCreateOrderRequestSchema
>;

export const storefrontOrderSchema = z
  .object({
    number: z.number().int(),
    externalReference: z.string(),
    status: z.enum(STOREFRONT_ORDER_STATUSES),
    total: decimalString,
    createdAt: z.string().datetime(),
    // Até quando o pedido espera o pagamento; nulo depois de pago.
    expiresAt: z.string().datetime().nullable(),
    paidAt: z.string().datetime().nullable(),
    shippedAt: z.string().datetime().nullable(),
    deliveredAt: z.string().datetime().nullable(),
    cancelledAt: z.string().datetime().nullable(),
    items: z.array(
      z
        .object({
          productVariantId: z.string().uuid(),
          quantity: z.number().int().positive(),
          unitPrice: decimalString,
          // `on_order`: sem unidade livre, vem por encomenda.
          fulfillment: z.enum(['reserved', 'on_order']),
        })
        .strict(),
    ),
    // A mensagem do cartão não volta: só a equipe a vê.
    gift: z.boolean(),
    // Prazo prometido na criação; com item por encomenda, vai até o prazo
    // dela (D19) e não muda quando a mercadoria chega.
    delivery: deliveryDays
      .extend({ city: z.string(), state: z.string().length(2) })
      .strict(),
  })
  .strict();
export type StorefrontOrder = z.infer<typeof storefrontOrderSchema>;

export const storefrontCancelOrderRequestSchema = z
  .object({ reason: z.string().trim().min(2).max(300).optional() })
  .strict();
export type StorefrontCancelOrderRequest = z.infer<
  typeof storefrontCancelOrderRequestSchema
>;

// ---------------------------------------------------------------------------
// Fase 4, PR-D (ADR-0024): pagamento do pedido na página do provedor.
//
// 1. `POST orders/:number/payment` devolve a URL; o site leva o cliente a ela.
// 2. O provedor devolve o cliente à `returnUrl` com `order_nsu`, `slug` e
//    `transaction_nsu`; o site repassa os três a `payment/check`.
// 3. Só `confirmed` quer dizer pago. Em `pending`, o site mostra que está
//    confirmando e consulta o pedido de novo; `under_review` é com a loja.
export const storefrontStartPaymentRequestSchema = z
  .object({
    returnUrl: z
      .string()
      .trim()
      .max(500)
      .url()
      .refine(
        (value) =>
          URL.canParse(value) &&
          new URL(value).protocol === 'https:' &&
          !new URL(value).username,
      ),
  })
  .strict();
export type StorefrontStartPaymentRequest = z.infer<
  typeof storefrontStartPaymentRequestSchema
>;

export const storefrontPaymentChargeSchema = z
  .object({
    checkoutUrl: z.string().url(),
    amount: decimalString,
    expiresAt: z.string().datetime().nullable(),
  })
  .strict();
export type StorefrontPaymentCharge = z.infer<
  typeof storefrontPaymentChargeSchema
>;

const providerRef = z.string().trim().min(1).max(200);
export const storefrontCheckPaymentRequestSchema = z
  .object({
    orderNsu: providerRef,
    slug: providerRef,
    transactionNsu: providerRef,
  })
  .strict();
export type StorefrontCheckPaymentRequest = z.infer<
  typeof storefrontCheckPaymentRequestSchema
>;

export const storefrontPaymentStatusSchema = z
  .object({
    payment: z.enum(['pending', 'confirmed', 'under_review']),
    orderStatus: z.enum(STOREFRONT_ORDER_STATUSES),
  })
  .strict();
export type StorefrontPaymentStatus = z.infer<
  typeof storefrontPaymentStatusSchema
>;

// ---------------------------------------------------------------------------
// Fase 3, PR-H (ADR-0013; ADR-0023): webhooks do ERP para o site.
//
// Cada envio é um POST JSON com os cabeçalhos abaixo. A assinatura é o
// HMAC-SHA256, em hexadecimal, de `${timestamp}.${eventId}.${corpo cru}`, com
// o segredo `whsec_…` mostrado ao configurar o endereço na credencial. Quem
// recebe recusa assinatura inválida ou carimbo com mais de 5 minutos de
// diferença, grava o id antes de processar e ignora repetições (entrega pelo
// menos uma vez, sem ordem garantida). O evento só traz ids: o estado atual
// vem da consulta ao ERP.
export const WEBHOOK_HEADERS = {
  eventId: 'x-mafa-event-id',
  eventType: 'x-mafa-event-type',
  timestamp: 'x-mafa-timestamp',
  signature: 'x-mafa-signature',
} as const;

/** Tolerância do carimbo de tempo, em segundos. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** Texto assinado: carimbo (segundos), id do evento e corpo cru. */
export const webhookSignedContent = (
  timestamp: number | string,
  eventId: string,
  rawBody: string,
) => `${timestamp}.${eventId}.${rawBody}`;

export const WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9_-]{43}$/;

const orderStatus = z.enum(STOREFRONT_ORDER_STATUSES);

export const webhookOrderStatusChangedSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal('order.status_changed'),
    version: z.literal(1),
    occurredAt: z.string().datetime(),
    data: z
      .object({
        number: z.number().int(),
        externalReference: z.string(),
        status: orderStatus,
        previousStatus: orderStatus.nullable(),
      })
      .strict(),
  })
  .strict();

export const webhookCatalogUpdatedSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal('catalog.updated'),
    version: z.literal(1),
    occurredAt: z.string().datetime(),
    data: z.object({ productId: z.string().uuid(), slug: z.string() }).strict(),
  })
  .strict();

export const webhookEventSchema = z.discriminatedUnion('type', [
  webhookOrderStatusChangedSchema,
  webhookCatalogUpdatedSchema,
]);
export type WebhookEvent = z.infer<typeof webhookEventSchema>;
export type WebhookEventType = WebhookEvent['type'];
