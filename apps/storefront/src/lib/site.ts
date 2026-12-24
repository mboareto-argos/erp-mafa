// Lançamento (D45): enquanto for `false`, todo o site sai com noindex e sem
// sitemap. Muda só na Fase 6, junto com o domínio definitivo.
export const INDEXING_ENABLED = false;

export const SITE_NAME = 'MAFA Store';
export const SITE_SLOGAN = 'Sua seleção premium';

export const ROBOTS_HEADER = INDEXING_ENABLED ? null : 'noindex, nofollow';

export function siteUrl(env = process.env): URL {
  const value =
    env.SITE_URL ||
    (env.VERCEL_URL ? `https://${env.VERCEL_URL}` : 'http://localhost:3002');
  return new URL(value);
}

/** Link do atendimento, ou `null` sem número configurado. */
export function whatsappLink(message: string, env = process.env) {
  const number = (env.STORE_WHATSAPP ?? '').replace(/\D/g, '');
  if (!/^\d{12,13}$/.test(number)) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
