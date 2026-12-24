import type { StorefrontProductDetail } from '@erp-mafa/storefront-contracts';

const AVAILABILITY = {
  available: 'https://schema.org/InStock',
  on_order: 'https://schema.org/BackOrder',
  unavailable: 'https://schema.org/OutOfStock',
} as const;

/** Dados estruturados do produto, prontos para ir dentro de um `<script>`. */
export function productJsonLd(product: StorefrontProductDetail, base: URL) {
  const url = new URL(`/produto/${product.slug}`, base).href;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.shortDescription,
    url,
    image: product.images.map((image) => image.url),
    ...(product.brand
      ? { brand: { '@type': 'Brand', name: product.brand } }
      : {}),
    offers: product.variants.map((variant) => ({
      '@type': 'Offer',
      sku: variant.sku,
      price: variant.price,
      priceCurrency: 'BRL',
      availability: AVAILABILITY[variant.availability],
      url,
    })),
  };
  // Um texto do cadastro com "</script>" não pode fechar a tag.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
