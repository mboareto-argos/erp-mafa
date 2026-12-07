import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { InventoryService } from '../inventory.service';
import { currentUnitCost } from '../../catalog/products/variant-pricing';
import { FractionDto, OpenBottleDto, ReverseDto } from './fractioning.schema';

type Tx = Prisma.TransactionClient;
type PackagingItem = { productVariantId: string; unitCost: string };

const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const money = (value: Prisma.Decimal) =>
  value.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

// Fase 2, PR-E (ADR-0006; decisão D5): decants por fracionamento.
// - Abrir um frasco baixa 1 unidade da variação frasco e cria o frasco
//   aberto, que passa a ter só volume (nunca volta a ser vendido inteiro).
// - Fracionar consome volume do frasco aberto, gera N decants ao custo
//   proporcional (mais as embalagens cadastradas) e registra a perda como
//   custo da operação.
// - Reverter devolve ao frasco o volume de decants ainda em estoque; a
//   perda não volta. Tudo com movimentações de origem "fractioning".
@Injectable()
export class FractioningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  // Frascos abertos e operações de um produto, com o que ainda pode ser
  // revertido em cada fracionamento.
  async list(companyId: string, productId: string) {
    const bottles = await this.prisma.openBottle.findMany({
      where: { companyId, productVariant: { productId } },
      orderBy: [{ status: 'asc' }, { openedAt: 'desc' }],
      take: 20,
      include: {
        fractionings: {
          orderBy: { createdAt: 'desc' },
          include: { reversals: { select: { quantity: true } } },
        },
      },
    });
    return bottles.map((bottle) => ({
      id: bottle.id,
      productVariantId: bottle.productVariantId,
      originalMl: bottle.originalMl.toString(),
      remainingMl: bottle.remainingMl.toString(),
      unitCost: bottle.unitCost.toString(),
      status: bottle.status,
      openedAt: bottle.openedAt,
      operations: bottle.fractionings.map((operation) => ({
        id: operation.id,
        type: operation.type,
        decantVariantId: operation.decantVariantId,
        quantity: operation.quantity,
        decantMl: operation.decantMl?.toString() ?? null,
        volumeMl: operation.volumeMl.toString(),
        lossMl: operation.lossMl.toString(),
        lossReason: operation.lossReason,
        unitCost: operation.unitCost?.toString() ?? null,
        lossCost: operation.lossCost.toString(),
        createdAt: operation.createdAt,
        reversible:
          operation.type === 'fraction'
            ? operation.quantity -
              operation.reversals.reduce((sum, r) => sum + r.quantity, 0)
            : 0,
      })),
    }));
  }

  open(tenant: CurrentTenantContext, dto: OpenBottleDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const variant = await tx.productVariant.findFirst({
        where: { id: dto.productVariantId, companyId, deletedAt: null },
        select: {
          id: true,
          type: true,
          volumeMl: true,
          status: true,
          product: { select: { kitMode: true, deletedAt: true } },
        },
      });
      if (!variant || variant.product.deletedAt)
        throw notFound('VARIANT_NOT_FOUND', 'Variação não encontrada.');
      if (
        variant.type !== 'frasco' ||
        !variant.volumeMl ||
        variant.product.kitMode
      )
        throw new AppError(
          'NOT_A_BOTTLE',
          'Só uma variação do tipo frasco, com volume, pode ser aberta.',
          HttpStatus.BAD_REQUEST,
          'productVariantId',
        );
      if (variant.status !== 'active')
        throw new AppError(
          'VARIANT_INACTIVE',
          'Esta variação está inativa.',
          HttpStatus.BAD_REQUEST,
          'productVariantId',
        );
      const unitCost = await currentUnitCost(tx, companyId, variant.id);
      const bottle = await tx.openBottle.create({
        data: {
          companyId,
          productVariantId: variant.id,
          originalMl: variant.volumeMl,
          remainingMl: variant.volumeMl,
          unitCost,
          createdBy: tenant.userId,
        },
      });
      await this.inventory.releaseStock(tx, {
        companyId,
        productVariantId: variant.id,
        quantity: 1,
        unitCost,
        originType: 'fractioning',
        originId: bottle.id,
        createdBy: tenant.userId,
      });
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'open_bottle.opened',
        entityType: 'open_bottle',
        entityId: bottle.id,
        afterData: {
          productVariantId: variant.id,
          originalMl: bottle.originalMl.toString(),
          unitCost: unitCost.toString(),
        },
      });
      return {
        id: bottle.id,
        originalMl: bottle.originalMl.toString(),
        remainingMl: bottle.remainingMl.toString(),
        unitCost: unitCost.toString(),
      };
    });
  }

  fraction(tenant: CurrentTenantContext, bottleId: string, dto: FractionDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const bottle = await findBottle(tx, companyId, bottleId);
      if (bottle.status !== 'open')
        throw new AppError(
          'BOTTLE_EXHAUSTED',
          'Este frasco já foi esgotado.',
          HttpStatus.CONFLICT,
        );

      const decant =
        dto.quantity > 0
          ? await findDecant(tx, companyId, bottle, dto.decantVariantId!)
          : null;
      const decantMl = decant ? D(decant.volumeMl!) : D(0);
      const lossMl = D(dto.lossMl);
      const volume = decantMl.mul(dto.quantity).add(lossMl);
      await consumeVolume(tx, bottle, volume);

      const costPerMl = D(bottle.unitCost).div(bottle.originalMl);
      const packaging: PackagingItem[] = [];
      for (const packagingId of dto.quantity > 0
        ? dto.packagingVariantIds
        : []) {
        await assertPackaging(tx, companyId, bottle, packagingId);
        packaging.push({
          productVariantId: packagingId,
          unitCost: (
            await currentUnitCost(tx, companyId, packagingId)
          ).toString(),
        });
      }
      const unitCost = decant
        ? money(
            packaging.reduce(
              (sum, item) => sum.add(item.unitCost),
              costPerMl.mul(decantMl),
            ),
          )
        : null;
      const lossCost = money(costPerMl.mul(lossMl));

      const operation = await tx.fractioning.create({
        data: {
          companyId,
          openBottleId: bottle.id,
          type: 'fraction',
          decantVariantId: decant?.id ?? null,
          quantity: dto.quantity,
          decantMl: decant ? decantMl : null,
          volumeMl: volume,
          lossMl,
          lossReason: dto.lossReason ?? null,
          unitCost,
          lossCost,
          packaging,
          createdBy: tenant.userId,
        },
      });
      for (const item of packaging)
        await this.inventory.releaseStock(tx, {
          companyId,
          productVariantId: item.productVariantId,
          quantity: dto.quantity,
          unitCost: item.unitCost,
          originType: 'fractioning',
          originId: operation.id,
          createdBy: tenant.userId,
        });
      if (decant && unitCost)
        await this.inventory.receiveGoods(tx, {
          companyId,
          productVariantId: decant.id,
          quantity: dto.quantity,
          unitCost,
          originType: 'fractioning',
          originId: operation.id,
          createdBy: tenant.userId,
        });

      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'fractioning.created',
        entityType: 'fractioning',
        entityId: operation.id,
        afterData: {
          openBottleId: bottle.id,
          decantVariantId: decant?.id ?? null,
          quantity: dto.quantity,
          volumeMl: volume.toString(),
          lossMl: lossMl.toString(),
          lossReason: dto.lossReason ?? null,
          unitCost: unitCost?.toString() ?? null,
          lossCost: lossCost.toString(),
          packaging,
        },
      });
      return this.summary(tx, bottle.id, operation.id);
    });
  }

  reverse(tenant: CurrentTenantContext, operationId: string, dto: ReverseDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const operation = await tx.fractioning.findFirst({
        where: { id: operationId, companyId },
        include: { reversals: { select: { quantity: true } } },
      });
      if (!operation)
        throw notFound('FRACTIONING_NOT_FOUND', 'Operação não encontrada.');
      if (
        operation.type !== 'fraction' ||
        !operation.decantVariantId ||
        !operation.decantMl ||
        !operation.unitCost
      )
        throw new AppError(
          'FRACTIONING_NOT_REVERSIBLE',
          'Só um fracionamento que gerou decants pode ser revertido.',
          HttpStatus.CONFLICT,
        );
      const reversible =
        operation.quantity -
        operation.reversals.reduce((sum, r) => sum + r.quantity, 0);
      if (dto.quantity > reversible)
        throw new AppError(
          'FRACTIONING_NOT_REVERSIBLE',
          `Só ${reversible} decant(s) desta operação ainda podem voltar ao frasco.`,
          HttpStatus.CONFLICT,
          'quantity',
          { reversible },
        );
      // ADR-0006: decant vendido não volta. Os decants são iguais entre si,
      // então vale o que está em estoque agora — mesmo que a empresa permita
      // estoque negativo.
      const balance = await tx.stockBalance.findUnique({
        where: {
          companyId_productVariantId: {
            companyId,
            productVariantId: operation.decantVariantId,
          },
        },
        select: { quantityAvailable: true },
      });
      const available = D(balance?.quantityAvailable ?? 0);
      if (available.lessThan(dto.quantity))
        throw new AppError(
          'DECANT_ALREADY_SOLD',
          'Não há decants em estoque suficientes para voltar ao frasco; os vendidos não voltam.',
          HttpStatus.CONFLICT,
          'quantity',
          { available: available.toString(), requested: dto.quantity },
        );

      const volume = D(operation.decantMl).mul(dto.quantity);
      const reversal = await tx.fractioning.create({
        data: {
          companyId,
          openBottleId: operation.openBottleId,
          type: 'reversal',
          decantVariantId: operation.decantVariantId,
          quantity: dto.quantity,
          decantMl: operation.decantMl,
          volumeMl: volume.negated(),
          unitCost: operation.unitCost,
          packaging: operation.packaging ?? [],
          reversedId: operation.id,
          createdBy: tenant.userId,
        },
      });
      await this.inventory.releaseStock(tx, {
        companyId,
        productVariantId: operation.decantVariantId,
        quantity: dto.quantity,
        unitCost: operation.unitCost,
        originType: 'fractioning',
        originId: reversal.id,
        createdBy: tenant.userId,
      });
      for (const item of (operation.packaging ?? []) as PackagingItem[])
        await this.inventory.receiveGoods(tx, {
          companyId,
          productVariantId: item.productVariantId,
          quantity: dto.quantity,
          unitCost: item.unitCost,
          originType: 'fractioning',
          originId: reversal.id,
          createdBy: tenant.userId,
        });
      await tx.openBottle.update({
        where: { id: operation.openBottleId },
        data: { remainingMl: { increment: volume }, status: 'open' },
      });
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'fractioning.reversed',
        entityType: 'fractioning',
        entityId: reversal.id,
        afterData: {
          reversedId: operation.id,
          quantity: dto.quantity,
          volumeMl: volume.toString(),
        },
      });
      return this.summary(tx, operation.openBottleId, reversal.id);
    });
  }

  private async summary(tx: Tx, bottleId: string, operationId: string) {
    const [bottle, operation] = await Promise.all([
      tx.openBottle.findUniqueOrThrow({ where: { id: bottleId } }),
      tx.fractioning.findUniqueOrThrow({ where: { id: operationId } }),
    ]);
    return {
      bottle: {
        id: bottle.id,
        remainingMl: bottle.remainingMl.toString(),
        status: bottle.status,
      },
      operation: {
        id: operation.id,
        type: operation.type,
        quantity: operation.quantity,
        volumeMl: operation.volumeMl.toString(),
        lossMl: operation.lossMl.toString(),
        unitCost: operation.unitCost?.toString() ?? null,
        lossCost: operation.lossCost.toString(),
      },
    };
  }
}

type Bottle = Awaited<ReturnType<typeof findBottle>>;

async function findBottle(tx: Tx, companyId: string, bottleId: string) {
  const bottle = await tx.openBottle.findFirst({
    where: { id: bottleId, companyId },
    include: { productVariant: { select: { productId: true } } },
  });
  if (!bottle)
    throw notFound('BOTTLE_NOT_FOUND', 'Frasco aberto não encontrado.');
  return bottle;
}

// Decant do mesmo produto, ativo e com volume (ADR-0019, item 3: o
// fracionamento só aceita decant como destino).
async function findDecant(
  tx: Tx,
  companyId: string,
  bottle: Bottle,
  decantVariantId: string,
) {
  const decant = await tx.productVariant.findFirst({
    where: { id: decantVariantId, companyId, deletedAt: null },
    select: {
      id: true,
      productId: true,
      type: true,
      volumeMl: true,
      status: true,
    },
  });
  if (
    !decant ||
    decant.productId !== bottle.productVariant.productId ||
    decant.type !== 'decant' ||
    !decant.volumeMl ||
    decant.status !== 'active'
  )
    throw new AppError(
      'INVALID_DECANT',
      'Escolha uma variação de decant ativa deste produto.',
      HttpStatus.BAD_REQUEST,
      'decantVariantId',
    );
  return decant;
}

// Embalagem é outro produto do estoque (frasquinho, caixa), nunca o próprio
// perfume nem um kit.
async function assertPackaging(
  tx: Tx,
  companyId: string,
  bottle: Bottle,
  packagingId: string,
) {
  const item = await tx.productVariant.findFirst({
    where: { id: packagingId, companyId, deletedAt: null, status: 'active' },
    select: { productId: true, product: { select: { kitMode: true } } },
  });
  if (
    !item ||
    item.productId === bottle.productVariant.productId ||
    item.product.kitMode
  )
    throw new AppError(
      'INVALID_PACKAGING',
      'Escolha como embalagem um item ativo de outro produto.',
      HttpStatus.BAD_REQUEST,
      'packagingVariantIds',
    );
}

// Baixa condicional e atômica do volume: duas operações ao mesmo tempo nunca
// passam do que resta no frasco. Esgotado, o frasco fecha.
async function consumeVolume(tx: Tx, bottle: Bottle, volume: Prisma.Decimal) {
  const updated = await tx.openBottle.updateMany({
    where: {
      id: bottle.id,
      status: 'open',
      remainingMl: { gte: volume },
    },
    data: { remainingMl: { decrement: volume } },
  });
  if (updated.count === 0) {
    const current = await tx.openBottle.findUniqueOrThrow({
      where: { id: bottle.id },
      select: { remainingMl: true },
    });
    throw new AppError(
      'VOLUME_INSUFFICIENT',
      `O frasco só tem ${current.remainingMl.toString()} ml.`,
      HttpStatus.BAD_REQUEST,
      'quantity',
      {
        remainingMl: current.remainingMl.toString(),
        requestedMl: volume.toString(),
      },
    );
  }
  await tx.openBottle.updateMany({
    where: { id: bottle.id, remainingMl: 0 },
    data: { status: 'exhausted' },
  });
}

function notFound(code: string, message: string) {
  return new AppError(code, message, HttpStatus.NOT_FOUND);
}
