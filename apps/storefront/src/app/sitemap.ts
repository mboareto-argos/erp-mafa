import type { MetadataRoute } from 'next';
import { getShowcase } from '@/lib/server/catalog';
import { INDEXING_ENABLED, siteUrl } from '@/lib/site';

/** Vazio até o lançamento (src/lib/site.ts). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!INDEXING_ENABLED) return [];
  const url = (path: string) => ({ url: new URL(path, siteUrl()).href });
  return [
    url('/'),
    url('/catalogo'),
    url('/ajuda'),
    ...(await getShowcase()).map(({ slug }) => url(`/produto/${slug}`)),
  ];
}
