// Lançamento (D45): enquanto for `false`, todo o site sai com noindex e sem
// sitemap. Muda só na Fase 6, junto com o domínio definitivo.
export const INDEXING_ENABLED = false;

export const SITE_NAME = 'MAFA Store';
export const SITE_SLOGAN = 'Sua seleção premium';

export const ROBOTS_HEADER = INDEXING_ENABLED ? null : 'noindex, nofollow';

export function siteUrl(env = process.env): URL {
  // O endereço vai nos e-mails e na volta do pagamento: precisa ser o fixo do
  // projeto ou da branch, não o de cada deploy.
  const host =
    (env.VERCEL_ENV === 'production'
      ? env.VERCEL_PROJECT_PRODUCTION_URL
      : env.VERCEL_BRANCH_URL) || env.VERCEL_URL;
  return new URL(
    env.SITE_URL || (host ? `https://${host}` : 'http://localhost:3002'),
  );
}

/** A compra fica fechada até o proprietário abrir (`CHECKOUT_ENABLED=true`):
 * antes do piloto, o site em produção é só vitrine. */
export const checkoutEnabled = (env = process.env) =>
  env.CHECKOUT_ENABLED === 'true';

/** Link do atendimento, ou `null` sem número configurado. */
export function whatsappLink(message: string, env = process.env) {
  const number = (env.STORE_WHATSAPP ?? '').replace(/\D/g, '');
  if (!/^\d{12,13}$/.test(number)) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
