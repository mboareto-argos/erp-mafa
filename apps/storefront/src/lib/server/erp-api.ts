import 'server-only';
import { randomUUID } from 'node:crypto';
import type { ZodType } from 'zod';
import {
  storefrontCatalogResponseSchema,
  storefrontDeliveryCheckResponseSchema,
  storefrontErrorSchema,
  storefrontOrderSchema,
  storefrontPaymentChargeSchema,
  storefrontPaymentStatusSchema,
  storefrontOlfactoryProfilesResponseSchema,
  storefrontPingResponseSchema,
  storefrontProductDetailSchema,
  type StorefrontCheckPaymentRequest,
  type StorefrontCreateOrderRequest,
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
    /** Dados do erro para quem chamou tratar; nunca vão para o log. */
    readonly details: Record<string, unknown> = {},
  ) {
    super(
      `ERP respondeu ${status ?? 'nada'} (${code}), requisição ${requestId}`,
    );
    this.name = 'ErpApiError';
  }
}

export type RequestOptions = { fetchImpl?: typeof fetch; timeoutMs?: number };
type Write = { body: unknown; idempotencyKey: string };

const erpGet = <T>(
  config: ErpApiConfig,
  path: string,
  schema: ZodType<T>,
  options?: RequestOptions,
) => erpRequest(config, path, schema, null, options);

// Toda conversa com o ERP passa por aqui: credencial, id de correlação, tempo
// limite e resposta validada pelo contrato. O cache fica em `catalog.ts`.
async function erpRequest<T>(
  config: ErpApiConfig,
  path: string,
  schema: ZodType<T>,
  write: Write | null,
  { fetchImpl = fetch, timeoutMs = write ? 20_000 : 8000 }: RequestOptions = {},
): Promise<T> {
  const requestId = randomUUID();
  let response: Response;
  try {
    response = await fetchImpl(`${config.baseUrl}${path}`, {
      ...(write ? { method: 'POST', body: JSON.stringify(write.body) } : {}),
      headers: {
        ...(write
          ? {
              'Content-Type': 'application/json',
              'Idempotency-Key': write.idempotencyKey,
            }
          : {}),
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
      error.success ? error.data.error.details : undefined,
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

export const fetchCatalog = (config: ErpApiConfig, options?: RequestOptions) =>
  erpGet(
    config,
    '/storefront/catalog/products',
    storefrontCatalogResponseSchema,
    options,
  );

export const fetchProfiles = (config: ErpApiConfig, options?: RequestOptions) =>
  erpGet(
    config,
    '/storefront/catalog/olfactory-profiles',
    storefrontOlfactoryProfilesResponseSchema,
    options,
  );

export const fetchProduct = (
  config: ErpApiConfig,
  slug: string,
  options?: RequestOptions,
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
  options?: RequestOptions,
) =>
  erpGet(
    config,
    `/storefront/delivery/check?cep=${encodeURIComponent(cep)}`,
    storefrontDeliveryCheckResponseSchema,
    options,
  );

// Pedido e pagamento (ADR-0012, ADR-0024). Toda rota com efeito leva a
// Idempotency-Key: repetir o envio não repete o efeito.
export const createOrder = (
  config: ErpApiConfig,
  order: StorefrontCreateOrderRequest,
  options?: RequestOptions,
) =>
  erpRequest(
    config,
    '/storefront/orders',
    storefrontOrderSchema,
    { body: order, idempotencyKey: order.externalReference },
    options,
  );

export const fetchOrder = (
  config: ErpApiConfig,
  number: number,
  options?: RequestOptions,
) =>
  erpGet(
    config,
    `/storefront/orders/${number}`,
    storefrontOrderSchema,
    options,
  );

export const cancelOrder = (
  config: ErpApiConfig,
  number: number,
  options?: RequestOptions,
) =>
  erpRequest(
    config,
    `/storefront/orders/${number}/cancel`,
    storefrontOrderSchema,
    { body: {}, idempotencyKey: `cancelar-${number}` },
    options,
  );

export const startPayment = (
  config: ErpApiConfig,
  number: number,
  returnUrl: string,
  options?: RequestOptions,
) =>
  erpRequest(
    config,
    `/storefront/orders/${number}/payment`,
    storefrontPaymentChargeSchema,
    { body: { returnUrl }, idempotencyKey: randomUUID() },
    options,
  );

export const checkPayment = (
  config: ErpApiConfig,
  number: number,
  refs: StorefrontCheckPaymentRequest,
  options?: RequestOptions,
) =>
  erpRequest(
    config,
    `/storefront/orders/${number}/payment/check`,
    storefrontPaymentStatusSchema,
    { body: refs, idempotencyKey: randomUUID() },
    options,
  );
