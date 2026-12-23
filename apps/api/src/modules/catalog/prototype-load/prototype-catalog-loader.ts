import { OlfactoryTermKind } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { OutboxService } from '../../events/outbox.service';
import { AuditService } from '../../audit/audit.service';
import type { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { BrandsService } from '../brands/brands.service';
import { FragranceLinesService } from '../fragrance-lines/fragrance-lines.service';
import { OlfactoryProfilesService } from '../olfactory/olfactory-profiles.service';
import {
  ensureDefaultTerms,
  termCode,
} from '../olfactory/olfactory-terms.service';
import { saveProfileSchema } from '../olfactory/olfactory.schema';
import { ProductVariantsService } from '../products/product-variants.service';
import { ProductsService } from '../products/products.service';

// Fase 2, PR-F (ADR-0019, item 5; decisão D8): carga inicial dos 39 produtos
// do protótipo do site, só em homologação (o script de linha de comando é
// que trava o ambiente). Usa os mesmos serviços da API, com as mesmas regras
// e a mesma auditoria. Regras:
// - produto com o mesmo SKU é enriquecido: só preenche o que está vazio
//   (conteúdo, linha, tipo e volume da variação principal), cria as
//   variações de decant que faltam e a ficha, se ainda não houver; nunca muda
//   preço, custo nem estoque do que já existe;
// - produto novo é criado inativo, sem estoque e com custo zero (o custo só
//   vem de recebimento ou fracionamento, DS-FORM-004);
// - toda ficha carregada fica "em revisão": os perfis do protótipo são
//   estimativas editoriais, não medições.
// Rodar de novo não duplica nada.

export interface PrototypeProduct {
  key: string;
  type: 'perfume' | 'splash' | 'spray' | 'locao';
  sku: string;
  name: string;
  arabicName: string | null;
  brand: string;
  gender: 'masculino' | 'feminino' | 'compartilhavel';
  line: string;
  family: string | null;
  accords: { name: string; weight: number }[];
  notes: { saida: string[]; coracao: string[]; fundo: string[] };
  flatNotes: boolean;
  notesUndisclosed: boolean;
  axes: Record<string, number>;
  contexts: Record<string, number>;
  fixation: number;
  projection: number;
  sensations: string[];
  tagline: string | null;
  story: string | null;
  persona: string | null;
  journey: string[];
  ifItWere: string[];
  auraColors: string[];
  references: { name: string; brand: string; comment: string }[];
  variants: {
    sku: string;
    type: 'frasco' | 'decant' | 'splash' | 'spray' | 'locao';
    volumeMl: number;
    price: number;
  }[];
}

export interface LoadOutcome {
  sku: string;
  action: 'created' | 'enriched';
  variantsCreated: number;
  profile: 'created' | 'kept';
}

type Terms = Map<string, string>;

export class PrototypeCatalogLoader {
  private readonly products: ProductsService;
  private readonly variants: ProductVariantsService;
  private readonly profiles: OlfactoryProfilesService;
  private readonly brands: BrandsService;
  private readonly lines: FragranceLinesService;

  constructor(private readonly prisma: PrismaService) {
    const audit = new AuditService(prisma);
    const outbox = new OutboxService(prisma, audit);
    this.products = new ProductsService(prisma, audit, outbox);
    this.variants = new ProductVariantsService(prisma, audit, outbox);
    this.profiles = new OlfactoryProfilesService(prisma, audit, outbox);
    this.brands = new BrandsService(prisma, audit);
    this.lines = new FragranceLinesService(prisma, audit);
  }

  /** Nome da linha da fragrância: o do produto-base, ou o código legível. */
  static lineNames(items: PrototypeProduct[]) {
    const byKey = new Map(items.map((item) => [item.key, item.name]));
    return new Map(
      items.map((item) => [
        item.line,
        byKey.get(item.line) ??
          item.line
            .split('-')
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join(' '),
      ]),
    );
  }

  /**
   * Carrega um produto. Deve rodar dentro de `prisma.withTenant`, para os
   * serviços compartilharem uma transação só (tudo ou nada por produto).
   */
  async load(
    tenant: CurrentTenantContext,
    item: PrototypeProduct,
    lineName: string,
  ): Promise<LoadOutcome> {
    const { companyId } = tenant;
    const terms = await this.terms(companyId);
    const brandId = await this.brandId(tenant, item.brand);
    const fragranceLineId = await this.lineId(tenant, lineName);
    const [main, ...decants] = item.variants;

    let product = await this.prisma.product.findFirst({
      where: { companyId, sku: item.sku, deletedAt: null },
      include: { variants: { where: { deletedAt: null } } },
    });
    const action = product ? 'enriched' : 'created';
    if (!product) {
      const created = await this.products.create(tenant, {
        sku: item.sku,
        name: item.name,
        unit: 'un',
        brandId,
        salePrice: main.price,
        variantType: main.type,
        volumeMl: main.volumeMl,
      });
      product = await this.prisma.product.findUniqueOrThrow({
        where: { id: created.id },
        include: { variants: { where: { deletedAt: null } } },
      });
    } else {
      // A variação principal sem tipo (cadastro antigo) ganha tipo e volume:
      // o fracionamento e as variações irmãs dependem deles.
      const current =
        product.variants.find((variant) => variant.skuVariant === item.sku) ??
        (product.variants.length === 1 ? product.variants[0] : undefined);
      if (current && current.type === null)
        await this.variants.update(tenant, product.id, current.id, {
          type: main.type,
          volumeMl: current.volumeMl ? undefined : main.volumeMl,
        });
    }

    let variantsCreated = 0;
    if (!product.kitMode)
      for (const decant of decants) {
        const taken = await this.prisma.productVariant.findFirst({
          where: { companyId, skuVariant: decant.sku },
          select: { id: true },
        });
        if (taken) continue;
        await this.variants.create(tenant, product.id, {
          skuVariant: decant.sku,
          type: decant.type,
          volumeMl: decant.volumeMl,
          salePrice: decant.price,
        });
        variantsCreated += 1;
      }

    const slugTaken = await this.prisma.product.findFirst({
      where: { companyId, slug: item.key, id: { not: product.id } },
      select: { id: true },
    });
    await this.products.update(companyId, product.id, {
      ...(product.slug || slugTaken ? {} : { slug: item.key }),
      ...(product.shortDescription
        ? {}
        : { shortDescription: item.tagline ?? undefined }),
      ...(product.gender ? {} : { gender: item.gender }),
      ...(product.arabicName || !item.arabicName
        ? {}
        : { arabicName: item.arabicName }),
      ...(product.fragranceLineId ? {} : { fragranceLineId }),
      ...(product.brandId ? {} : { brandId }),
    });
    if (action === 'created')
      await this.products.deactivate(companyId, product.id);

    const existingProfile = await this.prisma.olfactoryProfile.findUnique({
      where: { productId: product.id },
      select: { id: true },
    });
    if (!existingProfile)
      await this.profiles.save(tenant, product.id, this.profile(item, terms));

    return {
      sku: item.sku,
      action,
      variantsCreated,
      profile: existingProfile ? 'kept' : 'created',
    };
  }

  private async terms(companyId: string): Promise<Terms> {
    await this.prisma.$transaction((tx) => ensureDefaultTerms(tx, companyId));
    const rows = await this.prisma.olfactoryTerm.findMany({
      where: { companyId },
      select: { id: true, kind: true, code: true },
    });
    return new Map(rows.map((row) => [`${row.kind}:${row.code}`, row.id]));
  }

  private termId(terms: Terms, kind: OlfactoryTermKind, code: string) {
    const id = terms.get(`${kind}:${code}`);
    if (!id)
      throw new Error(
        `Termo da curadoria não encontrado: ${kind} "${code}". Confira as listas da curadoria.`,
      );
    return id;
  }

  private profile(item: PrototypeProduct, terms: Terms) {
    const id = (kind: OlfactoryTermKind, name: string) =>
      this.termId(terms, kind, termCode(name));
    const layers = item.flatNotes
      ? [...item.notes.saida, ...item.notes.coracao, ...item.notes.fundo].map(
          (name) => ({ name, layer: 'coracao' as const }),
        )
      : (['saida', 'coracao', 'fundo'] as const).flatMap((layer) =>
          item.notes[layer].map((name) => ({ name, layer })),
        );
    const seen = new Set<string>();
    const notes = item.notesUndisclosed
      ? []
      : layers
          .map(({ name, layer }) => ({ termId: id('note', name), layer }))
          .filter(({ termId }) => !seen.has(termId) && seen.add(termId));
    const [top, heart, base] = item.journey;
    const [fabric, hour, place, sound] = item.ifItWere;
    return saveProfileSchema.parse({
      familyId: item.family ? this.termId(terms, 'family', item.family) : null,
      fixation: item.fixation,
      projection: item.projection,
      notesUndisclosed: item.notesUndisclosed,
      tagline: item.tagline ?? '',
      story: item.story ?? '',
      persona: item.persona ?? '',
      journeyTop: top ?? '',
      journeyHeart: heart ?? '',
      journeyBase: base ?? '',
      ifFabric: fabric ?? '',
      ifHour: hour ?? '',
      ifPlace: place ?? '',
      ifSound: sound ?? '',
      auraColors: item.auraColors.slice(0, 3),
      notes,
      accords: item.accords.map(({ name, weight }) => ({
        termId: id('accord', name),
        weight,
      })),
      axes: Object.entries(item.axes).map(([code, value]) => ({
        termId: this.termId(terms, 'axis', code),
        value,
      })),
      contexts: Object.entries(item.contexts).map(([code, score]) => ({
        termId: this.termId(terms, 'context', code),
        score,
      })),
      sensations: item.sensations.map((code) =>
        this.termId(terms, 'sensation', code),
      ),
      // As referências do protótipo são aproximações da curadoria, não
      // inspiração documentada nem similaridade validada.
      references: item.references.map((reference) => ({
        type: 'caracteristicas_compartilhadas',
        name: reference.name,
        brand: reference.brand,
        comment: reference.comment,
      })),
    });
  }

  private async brandId(tenant: CurrentTenantContext, name: string) {
    const brand = await this.prisma.brand.findFirst({
      where: {
        companyId: tenant.companyId,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    return brand?.id ?? (await this.brands.create(tenant, { name })).id;
  }

  private async lineId(tenant: CurrentTenantContext, name: string) {
    const line = await this.prisma.fragranceLine.findFirst({
      where: {
        companyId: tenant.companyId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    return line?.id ?? (await this.lines.create(tenant, { name })).id;
  }
}
