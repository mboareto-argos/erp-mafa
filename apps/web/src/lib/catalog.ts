// Produto como a API devolve em GET /catalog/products (lista completa) e a
// busca usada nos fluxos de venda, compra e consulta.

export type CatalogProduct = {
  id: string;
  name: string;
  sku: string;
  status: string;
  imageUrl?: string | null;
  variants: CatalogVariant[];
  prices: { salePrice: string }[];
  /** Kit (BR §10.3, regra 11): null/ausente = produto comum. */
  kitMode?: 'assembled' | 'on_demand' | null;
  kitComponents?: { componentVariantId: string; quantity: string }[];
};

export type VariantType = 'frasco' | 'decant' | 'splash' | 'spray' | 'locao';

/** Variação como a API devolve (Fase 2: tipo, volume, situação e preço). */
export type CatalogVariant = {
  id: string;
  barcode?: string | null;
  skuVariant?: string;
  type?: VariantType | null;
  volumeMl?: string | null;
  status?: 'active' | 'inactive';
  /** Preço da loja mais recente da variação (fonte do custo). */
  prices?: { salePrice: string; costPrice?: string }[];
};

export const VARIANT_TYPE_LABEL: Record<VariantType, string> = {
  frasco: 'Frasco',
  decant: 'Decant',
  splash: 'Body splash',
  spray: 'Perfumed spray',
  locao: 'Loção',
};

/** "Decant 5 ml"; a variação antiga, sem tipo, não tem rótulo. */
export function variantLabel(variant: CatalogVariant): string | null {
  if (!variant.type) return null;
  const volume = variant.volumeMl ? ` ${Number(variant.volumeMl)} ml` : '';
  return `${VARIANT_TYPE_LABEL[variant.type]}${volume}`;
}

/**
 * Itens vendáveis (Fase 2): um item por variação ativa, cada um com o próprio
 * nome ("Asad · Decant 5 ml"), SKU, código de barras e preço. Produto antigo,
 * com uma única variação sem tipo, continua igual. As telas de venda, compra
 * e kit trabalham com estes itens, e cada item tem exatamente uma variação.
 */
export function sellableItems(products: CatalogProduct[]): CatalogProduct[] {
  return products.flatMap((product) => {
    const active = product.variants.filter(
      (variant) => (variant.status ?? 'active') === 'active',
    );
    if (active.length === 0) return [];
    if (active.length === 1 && !active[0].type)
      return [{ ...product, variants: active }];
    return active.map((variant) => {
      const label = variantLabel(variant);
      return {
        ...product,
        name: label ? `${product.name} · ${label}` : product.name,
        sku: variant.skuVariant ?? product.sku,
        variants: [variant],
        prices: variant.prices ?? [],
      };
    });
  });
}

/**
 * Estoque por variação com os kits "na hora" incluídos: o disponível deles é
 * quantos dá para montar com as peças (BR §10.3, regra 12). Kit "montado
 * antes" já tem estoque próprio.
 */
export function withKitAvailability(
  products: CatalogProduct[],
  stock: Record<string, number>,
) {
  const result = { ...stock };
  for (const product of products) {
    const variantId = product.variants[0]?.id;
    if (product.kitMode !== 'on_demand' || !variantId) continue;
    const pieces = product.kitComponents ?? [];
    result[variantId] =
      pieces.length === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              ...pieces.map((piece) =>
                Math.floor(
                  (stock[piece.componentVariantId] ?? 0) /
                    Number(piece.quantity),
                ),
              ),
            ),
          );
  }
  return result;
}

const normalize = (text: string) =>
  text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Formas equivalentes de um mesmo código numérico: leitores diferentes
 * devolvem o UPC-A de 12 dígitos ou o mesmo número como EAN-13 com um zero
 * à esquerda.
 */
function codeVariants(code: string) {
  const clean = code.trim().toUpperCase();
  const forms = new Set([clean]);
  if (/^\d{12}$/.test(clean)) forms.add(`0${clean}`);
  if (/^0\d{12}$/.test(clean)) forms.add(clean.slice(1));
  return forms;
}

/** Produto ativo cujo código de barras ou SKU é exatamente o código lido. */
export function findByCode(products: CatalogProduct[], code: string) {
  const forms = codeVariants(code);
  if (forms.has('')) return undefined;
  const active = products.filter(
    (product) => product.status === 'active' && product.variants[0],
  );
  return (
    active.find((product) =>
      product.variants.some(
        (variant) =>
          variant.barcode && forms.has(variant.barcode.trim().toUpperCase()),
      ),
    ) ?? active.find((product) => forms.has(product.sku.trim().toUpperCase()))
  );
}

/** Busca sem acento/caixa por nome, SKU ou código de barras; código exato vem primeiro. */
export function searchProducts(products: CatalogProduct[], query: string) {
  const q = normalize(query);
  const active = products.filter(
    (product) => product.status === 'active' && product.variants[0],
  );
  if (!q) return active;
  const exact = findByCode(active, query);
  const terms = q.split(/\s+/);
  const matches = active.filter((product) => {
    const codes = product.variants
      .map((variant) => variant.barcode ?? '')
      .join(' ');
    const haystack = `${normalize(product.name)} ${normalize(product.sku)} ${normalize(codes)}`;
    return terms.every((term) => haystack.includes(term));
  });
  if (exact && !matches.includes(exact)) matches.unshift(exact);
  return exact
    ? [exact, ...matches.filter((product) => product !== exact)]
    : matches;
}

export function primaryBarcode(product: CatalogProduct) {
  return product.variants[0]?.barcode ?? null;
}
