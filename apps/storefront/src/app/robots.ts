import type { MetadataRoute } from 'next';
import { INDEXING_ENABLED, siteUrl } from '@/lib/site';

// Sem `disallow` antes do lançamento: o buscador precisa abrir a página para
// ler o noindex. Bloquear aqui deixaria o endereço aparecer sem conteúdo.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    ...(INDEXING_ENABLED
      ? { sitemap: new URL('/sitemap.xml', siteUrl()).href }
      : {}),
  };
}
