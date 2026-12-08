import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { CreateProductDto } from './dto/create-product.schema';
import { UpdateProductDto } from './dto/update-product.schema';
import { RepriceProductDto } from './dto/reprice-product.schema';
import { IMAGE_SELECT, replaceMainImage } from './product-images.service';
import {
  SITE_CHANNEL,
  assertStillPublishable,
  publicationGaps,
} from './site-publication';
import { LATEST_STORE_PRICE, latestStorePrice } from './variant-pricing';

// Variação com atributos (Fase 2) e o preço da loja mais recente dela, que é
// a fonte do custo e do preço de venda daquela variação.
export const VARIANT_SELECT = {
  id: true,
  skuVariant: true,
  barcode: true,
  type: true,
  volumeMl: true,
  status: true,
  acceptsBackorder: true,
  prices: LATEST_STORE_PRICE,
} satisfies Prisma.ProductVariantSelect;

const PRODUCT_INCLUDE = {
  category: true,
  brand: true,
  variants: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' as const },
    select: VARIANT_SELECT,
  },
  // Compatibilidade: o preço da loja mais recente do produto. Com várias
  // variações, a tela usa o preço de cada variação (variants[].prices).
  prices: {
    where: { channel: null },
    orderBy: { effectiveFrom: 'desc' as const },
    take: 1,
  },
  // Kit (BR §10.3, regra 11): a tela calcula o disponível do kit "na hora"
  // a partir do estoque das peças.
  kitComponents: {
    where: { deletedAt: null },
    select: { componentVariantId: true, quantity: true } as const,
  },
} satisfies Prisma.ProductInclude;

const PRODUCT_DETAIL_INCLUDE = {
  category: true,
  brand: true,
  fragranceLine: { select: { id: true, name: true } },
  images: {
    where: { deletedAt: null },
    orderBy: [{ position: 'asc' as const }, { createdAt: 'asc' as const }],
    select: IMAGE_SELECT,
  },
  channelListings: {
    where: { channel: SITE_CHANNEL },
    select: {
      published: true,
      featured: true,
      position: true,
      publishedAt: true,
    },
  },
  variants: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' as const },
    select: VARIANT_SELECT,
  },
  prices: {
    where: { deletedAt: null, channel: null },
    orderBy: { effectiveFrom: 'desc' as const },
  },
  kitComponents: {
    where: { deletedAt: null },
    select: { componentVariantId: true, quantity: true } as const,
  },
} satisfies Prisma.ProductInclude;

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 20;

export type ListProductsParams = {
  q?: string;
  page?: number;
  pageSize?: number;
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async create(tenant: CurrentTenantContext, dto: CreateProductDto) {
    await this.assertBelongsToCompany(
      'category',
      dto.categoryId,
      tenant.companyId,
    );
    await this.assertBelongsToCompany('brand', dto.brandId, tenant.companyId);
    await this.assertBarcodeAvailable(tenant.companyId, dto.barcode);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            companyId: tenant.companyId,
            sku: dto.sku,
            name: dto.name,
            unit: dto.unit,
            categoryId: dto.categoryId,
            brandId: dto.brandId,
            minStock: dto.minStock,
            createdBy: tenant.userId,
          },
        });

        // Toda variacao referenciavel pelo Inventory futuro precisa de uma
        // ProductVariant (StockBalance nunca aponta pra Product direto) —
        // produtos sem variacao real ganham uma variante "padrao" implicita.
        const variant = await tx.productVariant.create({
          data: {
            companyId: tenant.companyId,
            productId: product.id,
            skuVariant: dto.sku,
            barcode: dto.barcode,
            attributes: {},
            type: dto.variantType,
            volumeMl: dto.volumeMl,
            createdBy: tenant.userId,
          },
        });

        if (dto.salePrice !== undefined) {
          await tx.productPrice.create({
            data: {
              companyId: tenant.companyId,
              productId: product.id,
              productVariantId: variant.id,
              // DS-FORM-004: custo não é digitado no cadastro. Até existir um
              // recebimento, o custo calculado parte de zero.
              costPrice: 0,
              salePrice: dto.salePrice,
              effectiveFrom: new Date(),
              createdBy: tenant.userId,
            },
          });
        }

        return tx.product.findUniqueOrThrow({
          where: { id: product.id },
          include: {
            variants: true,
            prices: true,
            category: true,
            brand: true,
          },
        });
      });
    } catch (error) {
      throw uniqueConflict(error, dto.barcode);
    }
  }

  // Retrocompatível: sem `page`, devolve o array completo de sempre (é o
  // que compras/vendas/estoque usam pra preencher seletor de produto — não
  // podem quebrar). Só quando `page` é informado é que a resposta muda de
  // formato para `{ items, total, page, pageSize }`, usado pela tela de
  // listagem/busca de Produtos.
  async list(companyId: string, params: ListProductsParams = {}) {
    const where: Prisma.ProductWhereInput = {
      companyId,
      deletedAt: null,
      ...(params.q
        ? { name: { contains: params.q, mode: 'insensitive' as const } }
        : {}),
    };

    if (!params.page) {
      return this.prisma.product.findMany({
        where,
        include: PRODUCT_INCLUDE,
        orderBy: { name: 'asc' },
      });
    }

    const pageSize = Math.min(
      params.pageSize ?? DEFAULT_PAGE_SIZE,
      MAX_PAGE_SIZE,
    );
    const page = Math.max(params.page, 1);
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: PRODUCT_INCLUDE,
        orderBy: { name: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async get(companyId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, companyId, deletedAt: null },
      include: PRODUCT_DETAIL_INCLUDE,
    });
    if (!product) {
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    // ADR-0018: preço próprio do site de cada variação (null = usa o da loja).
    const sitePrices = await this.prisma.productPrice.findMany({
      where: {
        companyId,
        productId: id,
        channel: 'site',
        deletedAt: null,
      },
      orderBy: { effectiveFrom: 'desc' },
      select: { productVariantId: true, salePrice: true, effectiveFrom: true },
    });
    const latestSite = new Map<string, (typeof sitePrices)[number]>();
    for (const price of sitePrices)
      if (price.productVariantId && !latestSite.has(price.productVariantId))
        latestSite.set(price.productVariantId, price);
    // ADR-0009, item 4: publicação no site do produto e de cada variação,
    // com o que falta para publicar.
    const [variantListings, missing] = await Promise.all([
      this.prisma.variantChannelListing.findMany({
        where: {
          companyId,
          channel: SITE_CHANNEL,
          productVariant: { productId: id },
        },
        select: { productVariantId: true, published: true },
      }),
      publicationGaps(this.prisma, companyId, id),
    ]);
    const variantPublished = new Map(
      variantListings.map((item) => [item.productVariantId, item.published]),
    );
    const { channelListings, ...rest } = product;
    const listing = channelListings[0];
    return {
      ...rest,
      siteListing: {
        published: listing?.published ?? false,
        featured: listing?.featured ?? false,
        position: listing?.position ?? null,
        publishedAt: listing?.publishedAt ?? null,
        missing,
      },
      variants: product.variants.map((variant) => {
        const site = latestSite.get(variant.id);
        return {
          ...variant,
          sitePrice: site
            ? { salePrice: site.salePrice, effectiveFrom: site.effectiveFrom }
            : null,
          // Sem linha própria, a variação acompanha o produto no site.
          sitePublished: variantPublished.get(variant.id) ?? true,
        };
      }),
    };
  }

  async update(companyId: string, id: string, dto: UpdateProductDto) {
    await this.findOwnedOrThrow(companyId, id);
    if (dto.categoryId) {
      await this.assertBelongsToCompany('category', dto.categoryId, companyId);
    }
    if (dto.brandId) {
      await this.assertBelongsToCompany('brand', dto.brandId, companyId);
    }
    if (dto.fragranceLineId)
      await this.assertBelongsToCompany(
        'fragranceLine',
        dto.fragranceLineId,
        companyId,
      );
    const { barcode, imageUrl, ...productData } = dto;
    await this.assertBarcodeAvailable(companyId, barcode, id);
    await this.assertSlugAvailable(companyId, dto.slug, id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Produto simples tem uma única variação "padrão": o código de
        // barras é dela (BR §10.3, variações).
        if (barcode !== undefined) {
          const variants = await tx.productVariant.count({
            where: { companyId, productId: id, deletedAt: null },
          });
          if (variants > 1)
            throw new AppError(
              'BARCODE_PER_VARIANT',
              'Este produto tem várias variações: informe o código de barras em cada uma.',
              HttpStatus.BAD_REQUEST,
              'barcode',
            );
          await tx.productVariant.updateMany({
            where: { companyId, productId: id, deletedAt: null },
            data: { barcode },
          });
        }
        await tx.product.update({ where: { id }, data: productData });
        // A foto principal de antes agora é a primeira das fotos do produto.
        if (imageUrl !== undefined)
          await replaceMainImage(tx, companyId, id, imageUrl);
        // Produto publicado não pode perder slug, descrição curta nem foto.
        await assertStillPublishable(tx, companyId, id);
        await this.outbox.catalogChanged(tx, companyId, [id]);
        return tx.product.findUniqueOrThrow({
          where: { id },
          include: PRODUCT_INCLUDE,
        });
      });
    } catch (error) {
      throw uniqueConflict(error, barcode);
    }
  }

  // Mesmo motivo do código de barras: conferido antes de gravar.
  private async assertSlugAvailable(
    companyId: string,
    slug: string | null | undefined,
    exceptProductId: string,
  ) {
    if (!slug) return;
    const taken = await this.prisma.product.findFirst({
      where: { companyId, slug, NOT: { id: exceptProductId } },
      select: { id: true },
    });
    if (taken)
      throw new AppError(
        'SLUG_IN_USE',
        'Já existe um produto com este endereço no site.',
        HttpStatus.CONFLICT,
        'slug',
      );
  }

  // BR §10.3: código de barras único na empresa. Conferido ANTES de gravar
  // porque, dentro da transação por requisição (RLS), um erro de unicidade
  // aborta a transação e o Prisma não informa qual índice conflitou
  // (meta.target = null com o papel restrito). O índice único continua
  // sendo a garantia final em caso de corrida.
  private async assertBarcodeAvailable(
    companyId: string,
    barcode: string | null | undefined,
    exceptProductId?: string,
  ) {
    if (!barcode) return;
    const taken = await this.prisma.productVariant.findFirst({
      where: {
        companyId,
        barcode,
        ...(exceptProductId ? { NOT: { productId: exceptProductId } } : {}),
      },
      select: { id: true },
    });
    if (taken)
      throw new AppError(
        'BARCODE_IN_USE',
        'Este código de barras já está em outro produto.',
        HttpStatus.CONFLICT,
        'barcode',
      );
  }

  // Nunca apaga — so inativa (RN 10.3.3/10.3.4 do Documento de Negocio).
  async deactivate(companyId: string, id: string) {
    await this.findOwnedOrThrow(companyId, id);
    return this.prisma.$transaction(async (tx) => {
      // Produto inativo sai também do site (ADR-0009, item 4). Ao reativar,
      // a publicação é feita de novo, de propósito.
      await tx.productChannelListing.updateMany({
        where: { companyId, productId: id, published: true },
        data: { published: false },
      });
      await this.outbox.catalogChanged(tx, companyId, [id]);
      return tx.product.update({
        where: { id },
        data: { status: 'inactive' },
      });
    });
  }

  // BR US-PROD-002: o produto poderá ser reativado.
  async reactivate(companyId: string, id: string) {
    await this.findOwnedOrThrow(companyId, id);
    return this.prisma.product.update({
      where: { id },
      data: { status: 'active' },
    });
  }

  // BR §10.3 regras 8-9: o preço mantém histórico; o custo permanece derivado
  // de recebimentos e ajustes autorizados (DS-FORM-004), nunca deste comando.
  async reprice(
    tenant: CurrentTenantContext,
    productId: string,
    dto: RepriceProductDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, companyId: tenant.companyId },
        include: { variants: { where: { deletedAt: null } } },
      });
      if (!product) {
        throw new AppError(
          'PRODUCT_NOT_FOUND',
          'Produto não encontrado.',
          HttpStatus.NOT_FOUND,
        );
      }
      const variant = resolveVariant(product.variants, dto.productVariantId);
      const channel = dto.channel ?? null;
      const storePrice = await latestStorePrice(
        tx,
        tenant.companyId,
        variant.id,
      );
      const previous = channel
        ? await tx.productPrice.findFirst({
            where: {
              companyId: tenant.companyId,
              productVariantId: variant.id,
              channel,
              deletedAt: null,
            },
            orderBy: { effectiveFrom: 'desc' },
          })
        : storePrice;

      // O custo é um só, por variação (ADR-0018): a linha do site só
      // registra o custo de agora para leitura; a fonte do custo continua
      // sendo o histórico da loja.
      const newPrice = await tx.productPrice.create({
        data: {
          companyId: tenant.companyId,
          productId,
          productVariantId: variant.id,
          channel,
          costPrice: storePrice?.costPrice ?? 0,
          salePrice: dto.salePrice,
          effectiveFrom: new Date(),
          createdBy: tenant.userId,
        },
      });

      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'product.repriced',
        entityType: 'product',
        entityId: productId,
        beforeData: previous
          ? {
              salePrice: previous.salePrice.toString(),
              costPrice: previous.costPrice.toString(),
            }
          : undefined,
        afterData: {
          productVariantId: variant.id,
          channel: channel ?? 'loja',
          salePrice: newPrice.salePrice.toString(),
          costPrice: newPrice.costPrice.toString(),
        },
        reason: dto.reason,
      });
      await this.outbox.catalogChanged(tx, tenant.companyId, [productId]);

      return tx.product.findUniqueOrThrow({
        where: { id: productId },
        include: PRODUCT_INCLUDE,
      });
    });
  }

  private async findOwnedOrThrow(companyId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, companyId },
    });
    if (!product) {
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    return product;
  }

  // Servico publico chamado pelo InventoryService quando uma compra e'
  // recebida (custo medio movel recalculado — RN 11.4 do Documento de
  // Negocio). Nunca edita uma linha existente de ProductPrice — insere uma
  // nova, carregando adiante o ultimo salePrice conhecido (DS-FORM-004:
  // custo e' sempre calculado, nunca digitado depois da criacao do produto).
  // Recebe o `tx` da transacao do chamador para manter atomicidade com o
  // recebimento (TA-ARCH-003) — nunca abre uma transacao própria aqui.
  async appendCostHistory(
    tx: Prisma.TransactionClient,
    params: {
      companyId: string;
      productId: string;
      productVariantId: string;
      costPrice: Prisma.Decimal.Value;
      createdBy?: string;
    },
  ) {
    const lastPrice = await latestStorePrice(
      tx,
      params.companyId,
      params.productVariantId,
    );

    return tx.productPrice.create({
      data: {
        companyId: params.companyId,
        productId: params.productId,
        productVariantId: params.productVariantId,
        costPrice: params.costPrice,
        salePrice: lastPrice?.salePrice ?? 0,
        effectiveFrom: new Date(),
        createdBy: params.createdBy,
      },
    });
  }

  private async assertBelongsToCompany(
    entity: 'category' | 'brand' | 'fragranceLine',
    id: string | undefined,
    companyId: string,
  ) {
    if (!id) return;
    const where = { id, companyId };
    const found =
      entity === 'category'
        ? await this.prisma.category.findFirst({ where })
        : entity === 'brand'
          ? await this.prisma.brand.findFirst({ where })
          : await this.prisma.fragranceLine.findFirst({
              where: { ...where, deletedAt: null },
            });
    if (!found) {
      const error = {
        category: ['INVALID_CATEGORY', 'Categoria inválida.', 'categoryId'],
        brand: ['INVALID_BRAND', 'Marca inválida.', 'brandId'],
        fragranceLine: [
          'INVALID_FRAGRANCE_LINE',
          'Linha da fragrância inválida.',
          'fragranceLineId',
        ],
      }[entity];
      throw new AppError(error[0], error[1], HttpStatus.BAD_REQUEST, error[2]);
    }
  }
}

// P2002 que escapou da conferência prévia (corrida entre dois cadastros):
// sem saber qual índice conflitou, a mensagem cobre os dois campos quando
// havia código de barras na requisição.
function uniqueConflict(error: unknown, barcode: string | null | undefined) {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  )
    return error;
  return new AppError(
    'SKU_IN_USE',
    barcode
      ? 'Já existe um produto com este SKU ou código de barras.'
      : 'Já existe um produto com este SKU.',
    HttpStatus.CONFLICT,
    'sku',
  );
}

// Variação alvo de um comando de preço. Sem variação informada, só é aceito
// quando o produto tem uma única variação ativa (comportamento de antes da
// Fase 2).
function resolveVariant(
  variants: { id: string; status: 'active' | 'inactive' }[],
  productVariantId: string | undefined,
) {
  if (productVariantId) {
    const found = variants.find((variant) => variant.id === productVariantId);
    if (!found)
      throw new AppError(
        'VARIANT_NOT_FOUND',
        'Variação não encontrada neste produto.',
        HttpStatus.NOT_FOUND,
        'productVariantId',
      );
    return found;
  }
  const active = variants.filter((variant) => variant.status === 'active');
  if (active.length !== 1)
    throw new AppError(
      'VARIANT_REQUIRED',
      'Este produto tem várias variações: escolha qual vai mudar de preço.',
      HttpStatus.BAD_REQUEST,
      'productVariantId',
    );
  return active[0];
}
