import 'server-only';
import { checkoutEnabled, siteUrl } from '@/lib/site';
import { prisma } from './db';
import { emailSenderFromEnv } from './email';
import { erpApiConfigFromEnv } from './erp-api';
import { logFailure } from './log';
import type { OrderDeps } from './orders';
import { visitorIp, withinLimit, type LimitedAction } from './rate-limit';
import { siteSecret } from './secret';

// Liga o pedido ao ambiente: banco, ERP, e-mail e endereço do site.
export function orderDeps(): OrderDeps {
  const erp = erpApiConfigFromEnv();
  if (!erp) throw new Error('API do ERP não configurada no site.');
  return {
    db: prisma,
    erp,
    email: emailSenderFromEnv(),
    site: siteUrl(),
    onFailure: logFailure,
  };
}

/** A compra está aberta e com tudo o que precisa para funcionar? */
export function shopReady() {
  if (!checkoutEnabled()) return false;
  const missing = [
    !siteSecret() && 'SITE_SECRET',
    !process.env.STOREFRONT_DATABASE_URL && 'STOREFRONT_DATABASE_URL',
    !erpApiConfigFromEnv() && 'API do ERP',
  ].filter(Boolean);
  if (missing.length)
    logFailure('compra_nao_configurada', `Falta: ${missing.join(', ')}`);
  return missing.length === 0;
}

/** Limite por IP. Sem o segredo ou o banco, consultas passam e o que cria
 * pedido não passa. */
export async function allowed(action: LimitedAction) {
  const readOnly = action === 'cep' || action === 'sacola';
  if (!siteSecret() || !process.env.STOREFRONT_DATABASE_URL) return readOnly;
  try {
    return await withinLimit(prisma, action, await visitorIp());
  } catch (error) {
    logFailure('limite_indisponivel', error);
    return readOnly;
  }
}
