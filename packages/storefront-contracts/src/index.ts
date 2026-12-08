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
