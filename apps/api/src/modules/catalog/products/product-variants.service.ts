import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { CreateVariantDto, UpdateVariantDto } from './dto/variant.schema';
import { VARIANT_SELECT } from './products.service';
import { assertStillPublishable } from './site-publication';

type Tx = Prisma.TransactionClient;

// Fase 2 (ADR-0009, item 3; ADR-0019): variações gerenciáveis. Cada variação
// tem SKU, código de barras, preço, custo e estoque próprios. Nunca apaga:
// inativar tira a variação de venda, compra e kit (RN 10.3.3).
@Injectable()
export class ProductVariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async create(
    tenant: CurrentTenantContext,
    productId: string,
    dto: CreateVariantDto,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const product = await this.findProduct(tx, companyId, productId);
      if (product.kitMode)
        throw new AppError(
          'KIT_VARIANTS_NOT_ALLOWED',
          'Kit não tem variações: cadastre cada versão do kit como um produto.',
          HttpStatus.BAD_REQUEST,
        );
      // A variação implícita antiga (sem tipo) é o próprio produto. Antes de
      // ganhar uma irmã, ela precisa dizer o que é, para a tela e o
      // fracionamento distinguirem frasco e decant.
      const untyped = await tx.productVariant.findFirst({
        where: { companyId, productId, deletedAt: null, type: null },
        select: { id: true },
      });
      if (untyped)
        throw new AppError(
          'VARIANT_DEFAULT_NEEDS_TYPE',
          'Defina o tipo e o volume da variação atual antes de criar outra.',
          HttpStatus.BAD_REQUEST,
          'type',
        );
      await this.assertSkuAvailable(tx, companyId, dto.skuVariant);
      await this.assertBarcodeAvailable(tx, companyId, dto.barcode);

      const variant = await tx.productVariant.create({
        data: {
          companyId,
          productId,
          skuVariant: dto.skuVariant,
          barcode: dto.barcode,
          attributes: {},
          type: dto.type,
          volumeMl: dto.volumeMl,
          createdBy: tenant.userId,
        },
      });
      if (dto.salePrice !== undefined) {
        await tx.productPrice.create({
          data: {
            companyId,
            productId,
            productVariantId: variant.id,
            // DS-FORM-004: custo calculado, parte de zero.
            costPrice: 0,
            salePrice: dto.salePrice,
            effectiveFrom: new Date(),
            createdBy: tenant.userId,
          },
        });
      }
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_variant.created',
        entityType: 'product_variant',
        entityId: variant.id,
        afterData: {
          productId,
          skuVariant: variant.skuVariant,
          type: variant.type,
          volumeMl: variant.volumeMl?.toString() ?? null,
          salePrice: dto.salePrice?.toString() ?? null,
        },
      });
      return this.findVariant(tx, companyId, productId, variant.id);
    });
  }

  async update(
    tenant: CurrentTenantContext,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const before = await this.findVariant(
        tx,
        companyId,
        productId,
        variantId,
      );
      if (dto.skuVariant && dto.skuVariant !== before.skuVariant)
        await this.assertSkuAvailable(tx, companyId, dto.skuVariant, variantId);
      if (dto.barcode)
        await this.assertBarcodeAvailable(
          tx,
          companyId,
          dto.barcode,
          variantId,
        );
      // Tipo e volume andam juntos: a variação nunca fica com só um deles.
      const type = dto.type ?? before.type;
      const volumeMl = dto.volumeMl ?? before.volumeMl;
      if ((type === null) !== (volumeMl === null))
        throw new AppError(
          'VARIANT_TYPE_AND_VOLUME',
          'Informe o tipo e o volume juntos.',
          HttpStatus.BAD_REQUEST,
          type === null ? 'type' : 'volumeMl',
        );

      await tx.productVariant.update({
        where: { id: variantId },
        data: {
          skuVariant: dto.skuVariant,
          barcode: dto.barcode,
          type: dto.type,
          volumeMl: dto.volumeMl,
          acceptsBackorder: dto.acceptsBackorder,
        },
      });
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_variant.updated',
        entityType: 'product_variant',
        entityId: variantId,
        beforeData: snapshot(before),
        afterData: { ...snapshot(before), ...plain(dto) },
      });
      return this.findVariant(tx, companyId, productId, variantId);
    });
  }

  async setStatus(
    tenant: CurrentTenantContext,
    productId: string,
    variantId: string,
    status: 'active' | 'inactive',
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const before = await this.findVariant(
        tx,
        companyId,
        productId,
        variantId,
      );
      if (before.status === status) return before;
      if (status === 'inactive') {
        const others = await tx.productVariant.count({
          where: {
            companyId,
            productId,
            deletedAt: null,
            status: 'active',
            NOT: { id: variantId },
          },
        });
        if (others === 0)
          throw new AppError(
            'VARIANT_LAST_ACTIVE',
            'É a única variação ativa: para tirar o produto de venda, inative o produto.',
            HttpStatus.BAD_REQUEST,
          );
      }
      await tx.productVariant.update({
        where: { id: variantId },
        data: { status },
      });
      // Produto publicado não pode ficar sem variação com preço no site.
      if (status === 'inactive')
        await assertStillPublishable(tx, companyId, productId);
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action:
          status === 'inactive'
            ? 'product_variant.deactivated'
            : 'product_variant.reactivated',
        entityType: 'product_variant',
        entityId: variantId,
        beforeData: { status: before.status },
        afterData: { status },
      });
      return this.findVariant(tx, companyId, productId, variantId);
    });
  }

  // ADR-0018: tirar o preço próprio do site faz o site voltar a usar o preço
  // da loja. As linhas ficam no banco (soft delete) e na auditoria.
  async clearSitePrice(
    tenant: CurrentTenantContext,
    productId: string,
    variantId: string,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      await this.findVariant(tx, companyId, productId, variantId);
      const now = new Date();
      const cleared = await tx.productPrice.updateMany({
        where: {
          companyId,
          productVariantId: variantId,
          channel: 'site',
          deletedAt: null,
        },
        data: { deletedAt: now },
      });
      if (cleared.count > 0)
        await this.audit.record(tx, {
          companyId,
          userId: tenant.userId,
          action: 'product_variant.site_price_cleared',
          entityType: 'product_variant',
          entityId: variantId,
          afterData: { channel: 'site', clearedRows: cleared.count },
        });
      if (cleared.count > 0)
        await this.outbox.catalogChanged(tx, companyId, [productId]);
      return this.findVariant(tx, companyId, productId, variantId);
    });
  }

  private async findProduct(tx: Tx, companyId: string, productId: string) {
    const product = await tx.product.findFirst({
      where: { id: productId, companyId, deletedAt: null },
    });
    if (!product)
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    return product;
  }

  private async findVariant(
    tx: Tx,
    companyId: string,
    productId: string,
    variantId: string,
  ) {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, companyId, productId, deletedAt: null },
      select: VARIANT_SELECT,
    });
    if (!variant)
      throw new AppError(
        'VARIANT_NOT_FOUND',
        'Variação não encontrada neste produto.',
        HttpStatus.NOT_FOUND,
      );
    const sitePrice = await tx.productPrice.findFirst({
      where: {
        companyId,
        productVariantId: variantId,
        channel: 'site',
        deletedAt: null,
      },
      orderBy: { effectiveFrom: 'desc' },
      select: { salePrice: true, effectiveFrom: true },
    });
    return { ...variant, sitePrice };
  }

  // Conferido antes de gravar pelo mesmo motivo do código de barras do
  // produto: dentro da transação com RLS, o erro de unicidade aborta a
  // transação sem dizer qual índice conflitou.
  private async assertSkuAvailable(
    tx: Tx,
    companyId: string,
    skuVariant: string,
    exceptVariantId?: string,
  ) {
    const [variant, product] = await Promise.all([
      tx.productVariant.findFirst({
        where: {
          companyId,
          skuVariant,
          ...(exceptVariantId ? { NOT: { id: exceptVariantId } } : {}),
        },
        select: { id: true },
      }),
      exceptVariantId
        ? null
        : tx.product.findFirst({
            where: { companyId, sku: skuVariant },
            select: { id: true },
          }),
    ]);
    if (variant || product)
      throw new AppError(
        'SKU_IN_USE',
        'Já existe um produto ou variação com este SKU.',
        HttpStatus.CONFLICT,
        'skuVariant',
      );
  }

  private async assertBarcodeAvailable(
    tx: Tx,
    companyId: string,
    barcode: string | null | undefined,
    exceptVariantId?: string,
  ) {
    if (!barcode) return;
    const taken = await tx.productVariant.findFirst({
      where: {
        companyId,
        barcode,
        ...(exceptVariantId ? { NOT: { id: exceptVariantId } } : {}),
      },
      select: { id: true },
    });
    if (taken)
      throw new AppError(
        'BARCODE_IN_USE',
        'Este código de barras já está em outra variação.',
        HttpStatus.CONFLICT,
        'barcode',
      );
  }
}

function snapshot(variant: {
  skuVariant: string;
  barcode: string | null;
  type: string | null;
  volumeMl: Prisma.Decimal | null;
  acceptsBackorder: boolean;
}) {
  return {
    skuVariant: variant.skuVariant,
    barcode: variant.barcode,
    type: variant.type,
    volumeMl: variant.volumeMl?.toString() ?? null,
    acceptsBackorder: variant.acceptsBackorder,
  };
}

function plain(dto: UpdateVariantDto) {
  return Object.fromEntries(
    Object.entries(dto)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, value === null ? null : String(value)]),
  );
}
