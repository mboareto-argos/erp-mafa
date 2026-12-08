import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import {
  AddImageDto,
  ReorderImagesDto,
  UpdateImageDto,
} from './dto/product-image.schema';
import { assertStillPublishable } from './site-publication';

type Tx = Prisma.TransactionClient;

const MAX_IMAGES = 10;

export const IMAGE_SELECT = {
  id: true,
  url: true,
  role: true,
  position: true,
  altText: true,
} satisfies Prisma.ProductImageSelect;

function activeImages(tx: Tx, companyId: string, productId: string) {
  return tx.productImage.findMany({
    where: { companyId, productId, deletedAt: null },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: IMAGE_SELECT,
  });
}

/**
 * products.image_url continua sendo a foto principal (telas atuais, recibo,
 * campanhas): é sempre a primeira foto, depois de renumerar as posições.
 */
async function normalize(tx: Tx, companyId: string, productId: string) {
  const images = await activeImages(tx, companyId, productId);
  await Promise.all(
    images
      .map((image, index) => ({ image, index }))
      .filter(({ image, index }) => image.position !== index)
      .map(({ image, index }) =>
        tx.productImage.update({
          where: { id: image.id },
          data: { position: index },
        }),
      ),
  );
  await tx.product.update({
    where: { id: productId },
    data: { imageUrl: images[0]?.url ?? null },
  });
  return images.map((image, index) => ({ ...image, position: index }));
}

/**
 * Compatibilidade com a foto principal de antes (PATCH do produto com
 * imageUrl): troca a primeira foto, cria uma se não houver, ou tira a primeira
 * quando a URL é nula.
 */
export async function replaceMainImage(
  tx: Tx,
  companyId: string,
  productId: string,
  url: string | null,
) {
  const [first] = await activeImages(tx, companyId, productId);
  if (url === null) {
    if (first)
      await tx.productImage.update({
        where: { id: first.id },
        data: { deletedAt: new Date() },
      });
  } else if (first) {
    await tx.productImage.update({ where: { id: first.id }, data: { url } });
  } else {
    await tx.productImage.create({
      data: { companyId, productId, url, role: 'frasco', position: 0 },
    });
  }
  return normalize(tx, companyId, productId);
}

// Fase 2, PR-C (ADR-0009, item 2): várias fotos com papel e ordem. O arquivo
// fica no armazenamento (ADR-0003); o web grava e apaga o arquivo, a API
// guarda a URL.
@Injectable()
export class ProductImagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async add(tenant: CurrentTenantContext, productId: string, dto: AddImageDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const count = await tx.productImage.count({
        where: { companyId, productId, deletedAt: null },
      });
      if (count >= MAX_IMAGES)
        throw new AppError(
          'IMAGE_LIMIT',
          `O produto já tem ${MAX_IMAGES} fotos. Remova uma antes de enviar outra.`,
          HttpStatus.BAD_REQUEST,
        );
      const image = await tx.productImage.create({
        data: {
          companyId,
          productId,
          url: dto.url,
          role: dto.role,
          altText: dto.altText,
          position: count,
          createdBy: tenant.userId,
        },
      });
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_image.added',
        entityType: 'product_image',
        entityId: image.id,
        afterData: { productId, role: image.role, position: image.position },
      });
      return { images: await normalize(tx, companyId, productId) };
    });
  }

  async update(
    tenant: CurrentTenantContext,
    productId: string,
    imageId: string,
    dto: UpdateImageDto,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const before = await this.findImage(tx, companyId, productId, imageId);
      await tx.productImage.update({
        where: { id: imageId },
        data: { role: dto.role, altText: dto.altText },
      });
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_image.updated',
        entityType: 'product_image',
        entityId: imageId,
        beforeData: { role: before.role, altText: before.altText },
        afterData: {
          role: dto.role ?? before.role,
          altText: dto.altText === undefined ? before.altText : dto.altText,
        },
      });
      return { images: await activeImages(tx, companyId, productId) };
    });
  }

  async reorder(
    tenant: CurrentTenantContext,
    productId: string,
    dto: ReorderImagesDto,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const current = await activeImages(tx, companyId, productId);
      const ids = new Set(current.map((image) => image.id));
      if (
        dto.imageIds.length !== current.length ||
        new Set(dto.imageIds).size !== dto.imageIds.length ||
        dto.imageIds.some((id) => !ids.has(id))
      )
        throw new AppError(
          'IMAGE_ORDER_INVALID',
          'A nova ordem precisa ter todas as fotos do produto, uma vez cada.',
          HttpStatus.BAD_REQUEST,
          'imageIds',
        );
      await Promise.all(
        dto.imageIds.map((id, position) =>
          tx.productImage.update({ where: { id }, data: { position } }),
        ),
      );
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_image.reordered',
        entityType: 'product',
        entityId: productId,
        beforeData: { imageIds: current.map((image) => image.id) },
        afterData: { imageIds: dto.imageIds },
      });
      return { images: await normalize(tx, companyId, productId) };
    });
  }

  /** Devolve a URL removida para o web apagar o arquivo. */
  async remove(
    tenant: CurrentTenantContext,
    productId: string,
    imageId: string,
  ) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await this.findProduct(tx, companyId, productId);
      const image = await this.findImage(tx, companyId, productId, imageId);
      await tx.productImage.update({
        where: { id: imageId },
        data: { deletedAt: new Date() },
      });
      const images = await normalize(tx, companyId, productId);
      await assertStillPublishable(tx, companyId, productId);
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'product_image.removed',
        entityType: 'product_image',
        entityId: imageId,
        beforeData: { productId, role: image.role, position: image.position },
      });
      return { removedUrl: image.url, images };
    });
  }

  private async findProduct(tx: Tx, companyId: string, productId: string) {
    const product = await tx.product.findFirst({
      where: { id: productId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!product)
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
  }

  private async findImage(
    tx: Tx,
    companyId: string,
    productId: string,
    imageId: string,
  ) {
    const image = await tx.productImage.findFirst({
      where: { id: imageId, companyId, productId, deletedAt: null },
      select: IMAGE_SELECT,
    });
    if (!image)
      throw new AppError(
        'IMAGE_NOT_FOUND',
        'Foto não encontrada neste produto.',
        HttpStatus.NOT_FOUND,
      );
    return image;
  }
}
