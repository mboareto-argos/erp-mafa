import 'server-only';
import {
  storefrontPingResponseSchema,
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

export async function pingErp(
  config: ErpApiConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<StorefrontPingResponse> {
  const response = await fetchImpl(`${config.baseUrl}/storefront/ping`, {
    headers: {
      Authorization: `Bearer ${config.credential}`,
      ...(config.bypassSecret
        ? { 'x-vercel-protection-bypass': config.bypassSecret }
        : {}),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`ERP respondeu ${response.status}`);
  return storefrontPingResponseSchema.parse(await response.json());
}
