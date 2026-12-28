import type { StorefrontProductSummary } from '@erp-mafa/storefront-contracts';
import { VARIANT_LABEL, volume, type Variant } from './catalog/model';

// Sacola: o navegador guarda o que o cliente escolheu; nome, preço e
// disponibilidade vêm sempre do ERP.
export type CartEntry = {
  variantId: string;
  slug: string;
  name: string;
  quantity: number;
  /** Preço visto por último, para avisar quando mudar. */
  seen: string;
};

export type CartProduct = Pick<
  StorefrontProductSummary,
  'slug' | 'name' | 'brand' | 'image' | 'variants'
>;

export type CartLine = {
  entry: CartEntry;
  product: CartProduct;
  variant: Variant;
};

export const variantDetail = (variant: Pick<Variant, 'type' | 'volumeMl'>) =>
  [variant.type && VARIANT_LABEL[variant.type], volume(variant)]
    .filter(Boolean)
    .join(' de ') || null;

const isEntry = (value: unknown): value is CartEntry => {
  const entry = value as CartEntry | null;
  return (
    typeof entry?.variantId === 'string' &&
    typeof entry.slug === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.seen === 'string' &&
    Number.isInteger(entry.quantity) &&
    entry.quantity > 0
  );
};

/** Conteúdo estragado ou de outra versão vira sacola vazia. */
export function parseCart(raw: string | null): CartEntry[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? value.filter(isEntry).slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function addEntry(
  entries: CartEntry[],
  added: CartEntry,
  max: number,
): CartEntry[] {
  const current = entries.find((e) => e.variantId === added.variantId);
  if (!current) return [...entries, added];
  return entries.map((entry) =>
    entry === current
      ? {
          ...added,
          quantity: Math.min(max, current.quantity + added.quantity),
        }
      : entry,
  );
}

/** Troca o tamanho; se ele já estava na sacola, as linhas se juntam. */
export function swapVariant(
  entries: CartEntry[],
  from: string,
  to: Variant,
): CartEntry[] {
  const current = entries.find((entry) => entry.variantId === from);
  if (!current || from === to.id) return entries;
  const other = entries.find((entry) => entry.variantId === to.id);
  const next = {
    ...current,
    variantId: to.id,
    seen: to.price,
    quantity: Math.min(
      to.maxPerOrder,
      current.quantity + (other?.quantity ?? 0),
    ),
  };
  return entries
    .filter((entry) => entry !== other)
    .map((entry) => (entry === current ? next : entry));
}

/** Junta a sacola ao catálogo atual. `gone`: saiu do site. */
export function matchCart(entries: CartEntry[], products: CartProduct[]) {
  const lines: CartLine[] = [];
  const gone: CartEntry[] = [];
  for (const entry of entries) {
    const product = products.find(({ slug, variants }) =>
      slug === entry.slug
        ? variants.some(({ id }) => id === entry.variantId)
        : false,
    );
    const variant = product?.variants.find(({ id }) => id === entry.variantId);
    if (product && variant) lines.push({ entry, product, variant });
    else gone.push(entry);
  }
  return { lines, gone };
}

const cents = (price: string) => Math.round(Number(price) * 100);

/** Só para mostrar: o valor cobrado é o que o ERP calcula. */
export function cartTotals(lines: CartLine[]) {
  const sum = (price: (variant: Variant) => string) =>
    lines.reduce(
      (total, { entry, variant }) =>
        total + cents(price(variant)) * entry.quantity,
      0,
    );
  const total = sum((variant) => variant.price);
  const full = sum((variant) => variant.referencePrice ?? variant.price);
  return {
    count: lines.reduce((n, { entry }) => n + entry.quantity, 0),
    full: full / 100,
    discount: (full - total) / 100,
    total: total / 100,
  };
}

/** O pedido sai de uma vez: vale o prazo do item mais demorado. */
export function cartDelivery(lines: CartLine[]) {
  const all = lines.flatMap(({ variant }) => variant.delivery ?? []);
  if (!all.length) return null;
  return {
    minBusinessDays: Math.max(...all.map((d) => d.minBusinessDays)),
    maxBusinessDays: Math.max(...all.map((d) => d.maxBusinessDays)),
  };
}
