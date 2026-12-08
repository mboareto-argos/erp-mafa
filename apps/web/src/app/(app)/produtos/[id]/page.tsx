import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  ChevronLeft,
  Pencil,
  ScanBarcode,
  ShoppingBag,
  ShoppingCart,
} from 'lucide-react';
import { KitPanel } from '@/components/catalog/kit-panel';
import { OlfactoryPanel } from '@/components/catalog/olfactory-panel';
import {
  FractioningPanel,
  type OpenBottle,
} from '@/components/inventory/fractioning-panel';
import { PromotionsPanel } from '@/components/catalog/promotions-panel';
import { ProductPhotoEditor } from '@/components/catalog/product-photo-editor';
import {
  VariantsPanel,
  type PanelVariant,
} from '@/components/catalog/variants-panel';
import {
  SitePanel,
  type SiteContent,
  type SiteImage,
  type SiteListing,
} from '@/components/catalog/site-panel';
import { Button } from '@/components/ui/button';
import {
  sellableItems,
  variantLabel,
  type CatalogProduct,
} from '@/lib/catalog';
import { KIT_MODE_LABEL, type KitDetail } from '@/lib/kits';
import type { Promotion } from '@/lib/promotions';
import type { OlfactoryProfile, OlfactoryTerm } from '@/lib/olfactory';
import { formatCents, toCents } from '@/lib/money';
import {
  ApiRequestError,
  backendAuthenticatedRequest,
  getSession,
} from '@/lib/session';
import { cn } from '@/lib/utils';

type ProductDetail = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  status: string;
  imageUrl?: string | null;
  minStock?: string | null;
  category?: { name: string } | null;
  brand?: { name: string } | null;
  variants: (PanelVariant & { sitePublished?: boolean })[];
  prices: { salePrice: string; effectiveFrom: string }[];
  kitMode?: 'assembled' | 'on_demand' | null;
  // Fase 2, PR-C: conteúdo e publicação no site.
  images?: SiteImage[];
  siteListing?: SiteListing;
} & SiteContent;
type Balance = {
  productVariantId: string;
  quantityAvailable: string;
  quantityInTransit?: string;
};

const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso));

// Página do produto, no espírito de uma vitrine: preço e estoque em destaque
// e as ações do dia a dia (vender, comprar mais). É para onde a consulta por
// código de barras leva.
export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = (await getSession()) as { permissions: string[] } | null;
  const permissions = session?.permissions ?? [];
  if (!permissions.includes('view_catalog')) redirect('/inicio');
  const can = (permission: string) => permissions.includes(permission);

  const { id } = await params;
  const [product, balances, delivery, promotions] = await Promise.all([
    (
      backendAuthenticatedRequest(
        `/catalog/products/${id}`,
      ) as Promise<ProductDetail>
    ).catch((error: unknown) => {
      if (
        error instanceof ApiRequestError &&
        (error.status === 404 || error.status === 400)
      )
        notFound();
      throw error;
    }),
    can('view_inventory')
      ? (
          backendAuthenticatedRequest('/inventory/balances') as Promise<
            Balance[]
          >
        ).catch(() => [] as Balance[])
      : Promise.resolve(null),
    // Fase 3, PR-B (D20): custo logístico estimado, para a margem do site.
    can('view_company_settings')
      ? (
          backendAuthenticatedRequest('/delivery/settings') as Promise<{
            logisticsCost: string;
          }>
        ).catch(() => null)
      : Promise.resolve(null),
    // Fase 3, PR-C: promoções do site (o 404 do produto já sai acima).
    (
      backendAuthenticatedRequest(
        `/catalog/products/${id}/promotions`,
      ) as Promise<Promotion[]>
    ).catch(() => [] as Promotion[]),
  ]);

  // Kit (BR §10.3, regras 11 a 13): detalhe das peças e, para quem edita a
  // composição, o catálogo para buscar as peças.
  // Fase 2, PR-E (ADR-0006): fraciona quem tem frasco e decant com volume.
  const frascoVariants = product.variants.filter(
    (item) =>
      item.type === 'frasco' && item.volumeMl && item.status !== 'inactive',
  );
  const decantVariants = product.variants.filter(
    (item) =>
      item.type === 'decant' && item.volumeMl && item.status !== 'inactive',
  );
  const fractionable =
    !product.kitMode &&
    frascoVariants.length > 0 &&
    decantVariants.length > 0 &&
    can('view_inventory');

  const [kit, catalog, lines, olfactory, terms, bottles] = await Promise.all([
    product.kitMode
      ? (
          backendAuthenticatedRequest(
            `/kits/${product.id}`,
          ) as Promise<KitDetail>
        ).catch(() => null)
      : Promise.resolve(null),
    // Peças do kit (manage_catalog) e embalagens do fracionamento
    // (adjust_stock) vêm do mesmo catálogo.
    can('manage_catalog') || can('adjust_stock')
      ? (
          backendAuthenticatedRequest('/catalog/products') as Promise<
            CatalogProduct[]
          >
        )
          .then(sellableItems)
          .catch(() => [] as CatalogProduct[])
      : Promise.resolve([] as CatalogProduct[]),
    can('manage_catalog')
      ? (
          backendAuthenticatedRequest('/catalog/fragrance-lines') as Promise<
            { id: string; name: string }[]
          >
        ).catch(() => [])
      : Promise.resolve([]),
    // Fase 2, PR-D: ficha olfativa e os nomes das listas da curadoria.
    (
      backendAuthenticatedRequest(
        `/catalog/products/${product.id}/olfactory-profile`,
      ) as Promise<{ profile: OlfactoryProfile | null }>
    )
      .then((result) => result.profile)
      .catch(() => null),
    (
      backendAuthenticatedRequest('/catalog/olfactory-terms') as Promise<
        OlfactoryTerm[]
      >
    ).catch(() => [] as OlfactoryTerm[]),
    fractionable
      ? (
          backendAuthenticatedRequest(
            `/inventory/fractioning/products/${product.id}`,
          ) as Promise<OpenBottle[]>
        ).catch(() => [] as OpenBottle[])
      : Promise.resolve([] as OpenBottle[]),
  ]);
  const stockMap = Object.fromEntries(
    (balances ?? []).map((item) => [
      item.productVariantId,
      Number(item.quantityAvailable),
    ]),
  );

  // Fase 2: com mais de uma variação (ou variação com tipo), preço, estoque e
  // código de barras são de cada variação, no painel "Variações".
  const activeVariants = product.variants.filter(
    (item) => item.status !== 'inactive',
  );
  const multi =
    product.variants.length > 1 || product.variants.some((item) => item.type);
  const variant = activeVariants[0] ?? product.variants[0];
  const variantBalances = (balances ?? []).filter((item) =>
    activeVariants.some((active) => active.id === item.productVariantId),
  );
  const balance = balances?.find(
    (item) => item.productVariantId === variant?.id,
  );
  const sum = (key: 'quantityAvailable' | 'quantityInTransit') =>
    variantBalances.reduce((total, item) => total + Number(item[key] ?? 0), 0);
  // Kit "na hora" não tem estoque próprio: o disponível é quantos dá para
  // montar com as peças.
  const available =
    product.kitMode === 'on_demand' && kit
      ? kit.canAssemble
      : multi && balances
        ? sum('quantityAvailable')
        : balance
          ? Number(balance.quantityAvailable)
          : balances
            ? 0
            : null;
  const inTransit = multi
    ? sum('quantityInTransit')
    : balance
      ? Number(balance.quantityInTransit ?? 0)
      : 0;
  const price = product.prices[0];
  const lowestVariantPrice = activeVariants
    .map((item) => item.prices?.[0]?.salePrice)
    .filter((value): value is string => value !== undefined)
    .sort((a, b) => Number(a) - Number(b))[0];
  const active = product.status === 'active';

  return (
    <main className="page-content grid max-w-4xl gap-5">
      <Link
        href="/produtos"
        className="inline-flex items-center gap-1 text-sm font-semibold text-neutral-500 hover:text-neutral-900"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Produtos
      </Link>

      <article className="grid gap-6 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:grid-cols-[minmax(0,280px)_minmax(0,1fr)] sm:p-6">
        <ProductPhotoEditor
          productId={product.id}
          productName={product.name}
          imageUrl={product.imageUrl ?? null}
          canManage={can('manage_catalog')}
        />

        <div className="grid content-start gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-brand-accent-hover uppercase">
              {[
                product.kitMode
                  ? `Kit · ${KIT_MODE_LABEL[product.kitMode]}`
                  : null,
                product.brand?.name,
                product.category?.name,
              ]
                .filter(Boolean)
                .join(' · ') || 'Produto'}
            </p>
            <h1 className="text-2xl font-semibold text-neutral-900">
              {product.name}
            </h1>
            {!active && (
              <span className="mt-2 inline-block rounded-sm bg-neutral-50 px-2 py-1 text-xs font-semibold text-neutral-700">
                Inativo — não aparece em vendas e compras
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <span className="block text-xs text-neutral-500">
                {multi ? 'A partir de' : 'Preço de venda'}
              </span>
              <strong className="text-display font-bold text-neutral-900 tabular-nums">
                {multi
                  ? lowestVariantPrice
                    ? formatCents(toCents(lowestVariantPrice))
                    : 'Sem preço'
                  : price
                    ? formatCents(toCents(price.salePrice))
                    : 'Sem preço'}
              </strong>
              {price && !multi && (
                <span className="block text-xs text-neutral-500">
                  desde {dateLabel(price.effectiveFrom)}
                </span>
              )}
            </div>
            {available !== null && (
              <div>
                <span
                  className={cn(
                    'inline-block rounded-sm px-2 py-1 text-sm font-semibold',
                    available <= 0
                      ? 'bg-danger-50 text-danger-600'
                      : 'bg-success-50 text-success-600',
                  )}
                >
                  {available <= 0
                    ? product.kitMode === 'on_demand'
                      ? 'Faltam peças'
                      : 'Sem estoque'
                    : product.kitMode === 'on_demand'
                      ? `Dá para montar ${available}`
                      : `${available} em estoque`}
                </span>
                {inTransit > 0 && (
                  <span className="mt-1 block text-xs text-info-600">
                    +{inTransit} a caminho
                  </span>
                )}
              </div>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-md bg-neutral-25 p-3 text-sm">
            <div>
              <dt className="text-xs text-neutral-500">Código de barras</dt>
              <dd className="font-mono text-neutral-900">
                {multi ? 'Por variação' : (variant?.barcode ?? '—')}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Código interno (SKU)</dt>
              <dd className="font-mono text-neutral-900">{product.sku}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Unidade</dt>
              <dd className="text-neutral-900">{product.unit}</dd>
            </div>
            <div>
              <dt className="text-xs text-neutral-500">Estoque mínimo</dt>
              <dd className="text-neutral-900">
                {product.minStock ? Number(product.minStock) : '—'}
              </dd>
            </div>
          </dl>

          <div className="grid gap-2 sm:flex sm:flex-wrap">
            {active && !multi && can('manage_sales') && variant && (
              <Button asChild size="lg">
                <Link href={`/vendas/nova?adicionar=${variant.id}`}>
                  <ShoppingCart aria-hidden="true" />
                  Adicionar a uma venda
                </Link>
              </Button>
            )}
            {active &&
              !multi &&
              !product.kitMode &&
              can('manage_purchasing') &&
              variant && (
                <Button asChild size="lg" variant="secondary">
                  <Link href={`/compras/nova?adicionar=${variant.id}`}>
                    <ShoppingBag aria-hidden="true" />
                    Comprar mais
                  </Link>
                </Button>
              )}
            {can('manage_catalog') && (
              <Button asChild size="lg" variant="tertiary">
                <Link href={`/produtos?edit=${product.id}`}>
                  <Pencil aria-hidden="true" />
                  Editar cadastro
                </Link>
              </Button>
            )}
          </div>
        </div>
      </article>

      {!product.kitMode && (multi || can('manage_catalog')) && (
        <VariantsPanel
          productId={product.id}
          productName={product.name}
          productSku={product.sku}
          productActive={active}
          variants={product.variants}
          stock={balances ? stockMap : null}
          canManage={can('manage_catalog')}
          canSell={can('manage_sales')}
          canBuy={can('manage_purchasing')}
          logisticsCost={delivery?.logisticsCost ?? null}
        />
      )}

      {can('manage_catalog') && product.siteListing && (
        <SitePanel
          productId={product.id}
          productName={product.name}
          content={product}
          listing={product.siteListing}
          images={product.images ?? []}
          lines={lines}
          variants={product.variants.map((item) => ({
            id: item.id,
            label: variantLabel(item) ?? item.skuVariant,
            active: item.status !== 'inactive',
            sitePublished: item.sitePublished ?? true,
          }))}
        />
      )}

      {(promotions.length > 0 || can('manage_catalog')) && (
        <PromotionsPanel
          productId={product.id}
          variants={product.variants
            .filter((item) => item.status !== 'inactive')
            .map((item) => ({
              id: item.id,
              label: variantLabel(item) ?? item.skuVariant,
            }))}
          promotions={promotions}
          canManage={can('manage_catalog')}
        />
      )}

      {fractionable && (
        <FractioningPanel
          productName={product.name}
          frascos={frascoVariants.map((item) => ({
            id: item.id,
            label: variantLabel(item) ?? item.skuVariant,
            stock: balances ? (stockMap[item.id] ?? 0) : null,
          }))}
          decants={decantVariants.map((item) => ({
            id: item.id,
            label: variantLabel(item) ?? item.skuVariant,
            volumeMl: Number(item.volumeMl),
          }))}
          packaging={catalog
            .filter((item) => item.id !== product.id && !item.kitMode)
            .map((item) => ({ id: item.variants[0].id, label: item.name }))}
          bottles={bottles}
          canOperate={can('adjust_stock')}
        />
      )}

      {!product.kitMode && (olfactory || can('manage_catalog')) && (
        <OlfactoryPanel
          productId={product.id}
          productName={product.name}
          profile={olfactory}
          terms={terms}
          canEdit={can('manage_catalog')}
          canApprove={can('approve_olfactory_profile')}
        />
      )}

      <KitPanel
        productId={product.id}
        productName={product.name}
        kitPriceCents={price ? toCents(price.salePrice) : 0}
        detail={kit}
        products={catalog}
        stock={stockMap}
        canManageCatalog={can('manage_catalog')}
        canAdjustStock={can('adjust_stock')}
      />

      <Button asChild variant="secondary" className="justify-self-start">
        <Link href="/produtos/consultar">
          <ScanBarcode aria-hidden="true" />
          Consultar outro produto
        </Link>
      </Button>
    </main>
  );
}
