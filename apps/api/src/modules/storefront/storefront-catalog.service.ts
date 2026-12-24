import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, ProductImageRole } from '@prisma/client';
import {
  storefrontCatalogResponseSchema,
  storefrontOlfactoryProfilesResponseSchema,
  storefrontProductDetailSchema,
  type StorefrontCatalogResponse,
  type StorefrontOlfactoryProfile,
  type StorefrontOlfactoryProfilesResponse,
  type StorefrontProductDetail,
  type StorefrontProductSummary,
} from '@erp-mafa/storefront-contracts';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { SITE_CHANNEL } from '../catalog/products/site-publication';
import type { FinalSitePrice } from '../catalog/promotions/channel-price';
import { PromotionsService } from '../catalog/promotions/promotions.service';
import { deliveryWindow } from '../sales/orders/business-days';
import {
  SiteAvailabilityService,
  type VariantAvailability,
} from '../inventory/availability/site-availability.service';

type Pricing = {
  prices: Map<string, FinalSitePrice>;
  availability: Map<string, VariantAvailability>;
  maxPerOrder: number;
  deliveryDays: { deliveryMinDays: number; deliveryMaxDays: number };
};

// Fase 2, PR-F (ADR-0008, decisão 5; ADR-0009; ADR-0019): catálogo lido pelo
// site. Toda consulta escolhe os campos um a um (`select`), nunca o registro
// inteiro, e a resposta passa pelo esquema `strict` do contrato. Custo,
// margem, fornecedor e saldo de estoque nunca são lidos aqui.

const VISIBLE_VARIANTS = {
  where: { deletedAt: null, status: 'active' },
  orderBy: [{ volumeMl: 'desc' }, { skuVariant: 'asc' }],
  select: {
    id: true,
    skuVariant: true,
    type: true,
    volumeMl: true,
    channelListings: {
      where: { channel: SITE_CHANNEL },
      select: { published: true },
    },
  },
} satisfies Prisma.Product$variantsArgs;

const IMAGES = {
  where: { deletedAt: null },
  orderBy: { position: 'asc' },
  select: { url: true, role: true, altText: true },
} satisfies Prisma.Product$imagesArgs;

const SUMMARY_SELECT = {
  id: true,
  slug: true,
  name: true,
  arabicName: true,
  gender: true,
  shortDescription: true,
  brand: { select: { name: true } },
  fragranceLine: { select: { name: true } },
  channelListings: {
    where: { channel: SITE_CHANNEL },
    select: { featured: true, position: true },
  },
  images: IMAGES,
  variants: VISIBLE_VARIANTS,
  olfactoryProfile: {
    select: {
      status: true,
      family: { select: { code: true, name: true } },
    },
  },
} satisfies Prisma.ProductSelect;

type SummaryRow = Prisma.ProductGetPayload<{ select: typeof SUMMARY_SELECT }>;

const TERM_SELECT = {
  code: true,
  name: true,
  description: true,
  groupCode: true,
  color: true,
} satisfies Prisma.OlfactoryTermSelect;

const PROFILE_SELECT = {
  status: true,
  fixation: true,
  projection: true,
  notesUndisclosed: true,
  tagline: true,
  story: true,
  persona: true,
  journeyTop: true,
  journeyHeart: true,
  journeyBase: true,
  ifFabric: true,
  ifHour: true,
  ifPlace: true,
  ifSound: true,
  auraColors: true,
  family: { select: TERM_SELECT },
  items: {
    orderBy: { position: 'asc' },
    select: {
      kind: true,
      layer: true,
      value: true,
      term: { select: TERM_SELECT },
    },
  },
  references: {
    orderBy: { position: 'asc' },
    select: { type: true, name: true, brand: true, comment: true },
  },
} satisfies Prisma.OlfactoryProfileSelect;

type ProfileRow = Prisma.OlfactoryProfileGetPayload<{
  select: typeof PROFILE_SELECT;
}>;

@Injectable()
export class StorefrontCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly promotions: PromotionsService,
    private readonly availability: SiteAvailabilityService,
  ) {}

  async list(companyId: string): Promise<StorefrontCatalogResponse> {
    const rows = await this.prisma.product.findMany({
      where: this.visibleWhere(companyId),
      select: SUMMARY_SELECT,
      take: 1000,
    });
    const prices = await this.sitePrices(companyId, rows);
    const items = rows
      .map((row) => this.summary(row, prices))
      .filter((entry) => entry !== null)
      .sort(
        (a, b) =>
          Number(b.item.featured) - Number(a.item.featured) ||
          a.position - b.position ||
          a.item.name.localeCompare(b.item.name, 'pt-BR'),
      )
      .map(({ item }) => item);
    return storefrontCatalogResponseSchema.parse({ items });
  }

  // Fase 5, PR-B: ficha aprovada de cada produto da lista, numa consulta só.
  // Passa pelo mesmo filtro da lista: o que não aparece lá não sai aqui.
  async olfactoryProfiles(
    companyId: string,
  ): Promise<StorefrontOlfactoryProfilesResponse> {
    const [rows, company] = await Promise.all([
      this.prisma.product.findMany({
        where: {
          ...this.visibleWhere(companyId),
          olfactoryProfile: { status: 'aprovada' },
        },
        select: {
          ...SUMMARY_SELECT,
          olfactoryProfile: { select: PROFILE_SELECT },
        },
        orderBy: { slug: 'asc' },
        take: 1000,
      }),
      this.prisma.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { publishOlfactoryReferences: true },
      }),
    ]);
    const pricing = await this.sitePrices(companyId, rows);
    return storefrontOlfactoryProfilesResponseSchema.parse({
      items: rows.flatMap((row) => {
        const entry = this.summary(row, pricing);
        return entry && row.olfactoryProfile
          ? [
              {
                slug: entry.item.slug,
                olfactory: olfactory(
                  row.olfactoryProfile,
                  company.publishOlfactoryReferences,
                ),
              },
            ]
          : [];
      }),
    });
  }

  async detail(
    companyId: string,
    slug: string,
  ): Promise<StorefrontProductDetail> {
    const row = await this.prisma.product.findFirst({
      where: { ...this.visibleWhere(companyId), slug },
      select: { ...SUMMARY_SELECT, longDescription: true },
    });
    const summary = row
      ? this.summary(row, await this.sitePrices(companyId, [row]))
      : null;
    if (!row || !summary)
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );

    const [profile, company] = await Promise.all([
      this.prisma.olfactoryProfile.findFirst({
        where: { companyId, productId: row.id, status: 'aprovada' },
        select: PROFILE_SELECT,
      }),
      this.prisma.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { publishOlfactoryReferences: true },
      }),
    ]);

    return storefrontProductDetailSchema.parse({
      ...summary.item,
      longDescription: row.longDescription,
      images: row.images.map(image),
      olfactory: profile
        ? olfactory(profile, company.publishOlfactoryReferences)
        : null,
    });
  }

  // Publicado no site, ativo e com endereço. A variação ainda precisa de
  // preço maior que zero (conferido em `summary`).
  private visibleWhere(companyId: string): Prisma.ProductWhereInput {
    return {
      companyId,
      deletedAt: null,
      status: 'active',
      slug: { not: null },
      shortDescription: { not: null },
      channelListings: { some: { channel: SITE_CHANNEL, published: true } },
    };
  }

  // Preço final no site por variação (ADR-0018): promoção válida, senão o
  // próprio do site, senão o da loja. Custo nunca é lido. Disponibilidade só
  // como estado (ADR-0022, item 4).
  private async sitePrices(
    companyId: string,
    rows: SummaryRow[],
  ): Promise<Pricing> {
    const ids = rows.flatMap((row) =>
      row.variants.map((variant) => variant.id),
    );
    const [prices, availability, company] = await Promise.all([
      this.promotions.finalSitePrices(companyId, ids),
      this.availability.forVariants(companyId, ids),
      this.prisma.company.findUniqueOrThrow({
        where: { id: companyId },
        select: {
          siteMaxPerOrder: true,
          deliveryMinDays: true,
          deliveryMaxDays: true,
        },
      }),
    ]);
    return {
      prices,
      availability,
      maxPerOrder: company.siteMaxPerOrder,
      deliveryDays: company,
    };
  }

  private summary(
    row: SummaryRow,
    { prices, availability, maxPerOrder, deliveryDays }: Pricing,
  ): { item: StorefrontProductSummary; position: number } | null {
    const variants = row.variants
      .filter((variant) => variant.channelListings[0]?.published !== false)
      .flatMap((variant) => {
        const final = prices.get(variant.id);
        if (!final || !final.price.greaterThan(0)) return [];
        const state = availability.get(variant.id)?.status ?? 'unavailable';
        return [
          {
            id: variant.id,
            sku: variant.skuVariant,
            type: variant.type,
            volumeMl: variant.volumeMl?.toString() ?? null,
            price: final.price.toString(),
            referencePrice: final.referencePrice?.toString() ?? null,
            promotionEndsAt: final.promotionEndsAt?.toISOString() ?? null,
            availability: state,
            delivery:
              state === 'unavailable'
                ? null
                : deliveryWindow(deliveryDays, state === 'on_order'),
            maxPerOrder,
          },
        ];
      });
    if (!row.slug || !row.shortDescription || variants.length === 0)
      return null;
    const listing = row.channelListings[0];
    const profile = row.olfactoryProfile;
    return {
      position: listing?.position ?? Number.MAX_SAFE_INTEGER,
      item: {
        slug: row.slug,
        name: row.name,
        arabicName: row.arabicName,
        brand: row.brand?.name ?? null,
        line: row.fragranceLine?.name ?? null,
        gender: row.gender,
        shortDescription: row.shortDescription,
        featured: listing?.featured ?? false,
        image: row.images[0] ? image(row.images[0]) : null,
        family:
          profile?.status === 'aprovada' && profile.family
            ? { code: profile.family.code, name: profile.family.name }
            : null,
        variants,
      },
    };
  }
}

function image(row: {
  url: string;
  role: ProductImageRole;
  altText: string | null;
}) {
  return { url: row.url, role: row.role, alt: row.altText };
}

function olfactory(
  profile: ProfileRow,
  publishReferences: boolean,
): StorefrontOlfactoryProfile {
  const items = (kind: string) =>
    profile.items.filter((item) => item.kind === kind);
  const note = (layer: string) =>
    items('note')
      .filter((item) => item.layer === layer)
      .map(({ term }) => ({
        code: term.code,
        name: term.name,
        description: term.description,
        color: term.color,
      }));
  return {
    family: profile.family
      ? {
          code: profile.family.code,
          name: profile.family.name,
          description: profile.family.description,
        }
      : null,
    fixation: profile.fixation,
    projection: profile.projection,
    notesUndisclosed: profile.notesUndisclosed,
    notes: profile.notesUndisclosed
      ? { saida: [], coracao: [], fundo: [] }
      : {
          saida: note('saida'),
          coracao: note('coracao'),
          fundo: note('fundo'),
        },
    accords: items('accord').map(({ term, value }) => ({
      code: term.code,
      name: term.name,
      weight: value ?? 0,
    })),
    axes: items('axis').map(({ term, value }) => ({
      code: term.code,
      name: term.name,
      description: term.description,
      value: value ?? 0,
    })),
    contexts: items('context').map(({ term, value }) => ({
      code: term.code,
      name: term.name,
      group: term.groupCode,
      score: value ?? 0,
    })),
    sensations: items('sensation').map(({ term }) => ({
      code: term.code,
      name: term.name,
      description: term.description,
    })),
    editorial: {
      tagline: profile.tagline,
      story: profile.story,
      persona: profile.persona,
      journey: {
        top: profile.journeyTop,
        heart: profile.journeyHeart,
        base: profile.journeyBase,
      },
      ifItWere: {
        fabric: profile.ifFabric,
        hour: profile.ifHour,
        place: profile.ifPlace,
        sound: profile.ifSound,
      },
      auraColors: profile.auraColors,
    },
    // ADR-0019, item 6: sem a liberação, nenhuma referência sai.
    references: publishReferences
      ? profile.references.map((reference) => ({
          type: reference.type,
          name: reference.name,
          brand: reference.brand,
          comment: reference.comment,
        }))
      : [],
  };
}
