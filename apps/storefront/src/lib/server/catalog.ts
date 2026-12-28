import 'server-only';
import { unstable_cache } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import type {
  StorefrontOlfactoryProfile,
  StorefrontProductDetail,
  StorefrontProductSummary,
} from '@erp-mafa/storefront-contracts';
import {
  erpApiConfigFromEnv,
  ErpApiError,
  fetchCatalog,
  fetchDelivery,
  fetchProduct,
  fetchProfiles,
} from './erp-api';
import { logFailure } from './log';
import { CATALOG_TTL_SECONDS, createReadThrough, entry } from './read-through';
import { presentImage } from './images';

// Catálogo lido do cache do servidor (ADR-0025, itens 24 e 25): o limite do
// ERP por credencial é dividido por todos os visitantes.
export const CATALOG_TAG = 'catalogo';

export type ShowcaseItem = StorefrontProductSummary & {
  profile: StorefrontOlfactoryProfile | null;
};

function config() {
  const value = erpApiConfigFromEnv();
  if (!value) throw new Error('API do ERP não configurada no site.');
  return value;
}

const readThrough = createReadThrough((error) =>
  logFailure('catalogo_desatualizado', error),
);

const promotionEnds = (items: Pick<StorefrontProductSummary, 'variants'>[]) =>
  items.flatMap((item) => item.variants.map((v) => v.promotionEndsAt));

async function loadShowcase() {
  const [catalog, profiles] = await Promise.all([
    fetchCatalog(config()),
    fetchProfiles(config()),
  ]);
  const bySlug = new Map(profiles.items.map((p) => [p.slug, p.olfactory]));
  const items: ShowcaseItem[] = catalog.items.map((item) => ({
    ...item,
    image: presentImage(item.image),
    profile: bySlug.get(item.slug) ?? null,
  }));
  return entry(items, Date.now(), promotionEnds(items));
}

async function loadProduct(slug: string) {
  const product = await fetchProduct(config(), slug);
  const value: StorefrontProductDetail = {
    ...product,
    image: presentImage(product.image),
    images: product.images.flatMap((image) => presentImage(image) ?? []),
  };
  return entry(value, Date.now(), promotionEnds([value]));
}

const options = { revalidate: CATALOG_TTL_SECONDS, tags: [CATALOG_TAG] };
const cachedShowcase = unstable_cache(loadShowcase, ['vitrine'], options);
const cachedProduct = unstable_cache(loadProduct, ['produto'], options);

/** Produtos publicados, com a ficha aprovada de cada um, na ordem do ERP. */
export const getShowcase = cache(async (): Promise<ShowcaseItem[]> => {
  // Nada é montado no build: o ERP só é consultado em uma visita.
  await connection();
  return readThrough(cachedShowcase, loadShowcase);
});

/** Para páginas que abrem mesmo sem o ERP. `null`: catálogo indisponível. */
export async function getShowcaseOrNull() {
  try {
    return await getShowcase();
  } catch (error) {
    // Sinais do próprio Next (página dinâmica) não são falha do ERP.
    unstable_rethrow(error);
    logFailure('catalogo_indisponivel', error);
    return null;
  }
}

/** `null`: o produto não existe ou saiu do site. */
export const getProduct = cache(
  async (slug: string): Promise<StorefrontProductDetail | null> => {
    // Endereço inventado não chega ao ERP: ele gastaria o limite de todos.
    const listed = (await getShowcase()).some((item) => item.slug === slug);
    if (!listed) return null;
    try {
      return await readThrough(
        () => cachedProduct(slug),
        () => loadProduct(slug),
      );
    } catch (error) {
      if (error instanceof ErpApiError && error.status === 404) return null;
      throw error;
    }
  },
);

/** Catálogo direto do ERP, para sacola e checkout (ADR-0025, item 25). */
export async function getFreshCatalog(): Promise<StorefrontProductSummary[]> {
  const { items } = await fetchCatalog(config());
  return items.map((item) => ({ ...item, image: presentImage(item.image) }));
}

/** CEP conferido sem cache, para o checkout. */
export const getFreshDelivery = (cep: string) => fetchDelivery(config(), cep);

// Consulta de prazo na vitrine. No checkout, o CEP é conferido sem
// cache. Só o resultado do CEP é guardado, sem ligação com o visitante.
export const getDelivery = unstable_cache(
  (cep: string) => fetchDelivery(config(), cep),
  ['entrega'],
  { revalidate: CATALOG_TTL_SECONDS, tags: ['entrega'] },
);
