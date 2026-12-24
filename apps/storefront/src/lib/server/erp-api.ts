import 'server-only';
import { randomUUID } from 'node:crypto';
import type { ZodType } from 'zod';
import {
  storefrontCatalogResponseSchema,
  storefrontDeliveryCheckResponseSchema,
  storefrontErrorSchema,
  storefrontOlfactoryProfilesResponseSchema,
  storefrontPingResponseSchema,
  storefrontProductDetailSchema,
  type StorefrontPingResponse,
} from '@erp-mafa/storefront-contracts';

// Cliente da API de canal do ERP (ADR-0008). SÓ NO SERVIDOR: a credencial
// nunca vai para o navegador ('server-only' quebra o build se um Client
// Component importar este arquivo).
export type ErpApiConfig = {
  baseUrl: string;
  credential: string;
  bypassSecret?: string;
};

export function erpApiConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): ErpApiConfig | null {
  const baseUrl = env.ERP_API_BASE_URL;
  const credential = env.STOREFRONT_API_CREDENTIAL;
  if (!baseUrl || !credential) return null;
  return {
    baseUrl: baseUrl.replace(/\/$/, ''),
    credential,
    bypassSecret: env.ERP_API_PROTECTION_BYPASS_SECRET || undefined,
  };
}

/** Falha ao falar com o ERP. Nunca carrega a URL nem a credencial. */
export class ErpApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly code: string,
    readonly requestId: string,
  ) {
    super(
      `ERP respondeu ${status ?? 'nada'} (${code}), requisição ${requestId}`,
    );
    this.name = 'ErpApiError';
  }
}

type GetOptions = { fetchImpl?: typeof fetch; timeoutMs?: number };

// Toda leitura do ERP passa por aqui: credencial, id de correlação, tempo
// limite e resposta validada pelo contrato. O cache fica em `catalog.ts`.
async function erpGet<T>(
  config: ErpApiConfig,
  path: string,
  schema: ZodType<T>,
  { fetchImpl = fetch, timeoutMs = 8000 }: GetOptions = {},
): Promise<T> {
  const requestId = randomUUID();
  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${config.credential}`,
        'X-Request-Id': requestId,
        ...(config.bypassSecret
          ? { 'x-vercel-protection-bypass': config.bypassSecret }
          : {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    throw new ErpApiError(
      null,
      timeout ? 'TEMPO_ESGOTADO' : 'SEM_CONEXAO',
      requestId,
    );
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = storefrontErrorSchema.safeParse(body);
    throw new ErpApiError(
      response.status,
      error.success ? error.data.error.code : 'SEM_CODIGO',
      requestId,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new ErpApiError(response.status, 'FORA_DO_CONTRATO', requestId);
  return parsed.data;
}

export function pingErp(
  config: ErpApiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<StorefrontPingResponse> {
  return erpGet(config, '/storefront/ping', storefrontPingResponseSchema, {
    fetchImpl,
  });
}

export const fetchCatalog = (config: ErpApiConfig, options?: GetOptions) =>
  erpGet(
    config,
    '/storefront/catalog/products',
    storefrontCatalogResponseSchema,
    options,
  );

export const fetchProfiles = (config: ErpApiConfig, options?: GetOptions) =>
  erpGet(
    config,
    '/storefront/catalog/olfactory-profiles',
    storefrontOlfactoryProfilesResponseSchema,
    options,
  );

export const fetchProduct = (
  config: ErpApiConfig,
  slug: string,
  options?: GetOptions,
) =>
  erpGet(
    config,
    `/storefront/catalog/products/${encodeURIComponent(slug)}`,
    storefrontProductDetailSchema,
    options,
  );

export const fetchDelivery = (
  config: ErpApiConfig,
  cep: string,
  options?: GetOptions,
) =>
  erpGet(
    config,
    `/storefront/delivery/check?cep=${encodeURIComponent(cep)}`,
    storefrontDeliveryCheckResponseSchema,
    options,
  );
