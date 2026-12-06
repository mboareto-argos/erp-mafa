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
