import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  type OnlineOrder,
  type OnlineOrderStatus,
  type OutboxEventStatus,
} from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { CurrentTenantContext } from '../tenancy/jwt-payload.interface';

type Tx = Prisma.TransactionClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STAFF_FIELDS = {
  id: true,
  type: true,
  version: true,
  payload: true,
  status: true,
  attempts: true,
  nextAttemptAt: true,
  lastAttemptAt: true,
  lastStatusCode: true,
  lastError: true,
  deliveredAt: true,
  failedAt: true,
  createdAt: true,
  integrationClient: { select: { id: true, name: true, prefix: true } },
} satisfies Prisma.OutboxEventSelect;

// Fase 3, PR-H (ADR-0013, itens 1 e 8; ADR-0023): gravação dos eventos na
// MESMA transação da mudança. Quem chama passa o `tx`; rollback da mudança
// desfaz o evento. O evento só existe se houver para onde enviar (credencial
// ativa com webhook e o escopo de leitura do assunto).
@Injectable()
export class OutboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** order.status_changed para a credencial que criou o pedido. */
  async orderStatusChanged(
    tx: Tx,
    order: Pick<
      OnlineOrder,
      | 'companyId'
      | 'integrationClientId'
      | 'number'
      | 'externalReference'
      | 'status'
    >,
    previousStatus: OnlineOrderStatus | null,
  ) {
    if (!order.integrationClientId) return;
    const client = await tx.integrationClient.findFirst({
      where: {
        id: order.integrationClientId,
        companyId: order.companyId,
        revokedAt: null,
        webhookUrl: { not: null },
        scopes: { has: 'orders:read' },
      },
      select: { id: true },
    });
    if (!client) return;
    await tx.outboxEvent.create({
      data: {
        companyId: order.companyId,
        integrationClientId: client.id,
        type: 'order.status_changed',
        version: 1,
        // Só o `data` do envelope; id, tipo, versão e data do evento saem
        // das colunas.
        payload: {
          number: order.number,
          externalReference: order.externalReference,
          status: order.status,
          previousStatus,
        },
      },
    });
    // Também em leituras: a expiração preguiçosa muda o pedido num GET.
    this.prisma.signalEvents();
  }

  /**
   * catalog.updated de cada produto, coalescido: no máximo um pendente por
   * produto e destino. A regra fica na função SQL, usada também pelo gatilho
   * de saldo.
   */
  async catalogChanged(tx: Tx, companyId: string, productIds: string[]) {
    for (const productId of new Set(productIds))
      await tx.$executeRaw`SELECT enqueue_catalog_updated(${companyId}::uuid, ${productId}::uuid)`;
    this.prisma.signalEvents();
  }

  /**
   * catalog.updated de cada produto no site cuja ficha aprovada atende ao
   * filtro (referências liberadas, termo renomeado). Ficha em revisão não
   * sai no canal, então não avisa.
   */
  async catalogChangedByProfiles(
    tx: Tx,
    companyId: string,
    profile: Prisma.OlfactoryProfileWhereInput,
  ) {
    const products = await tx.product.findMany({
      where: {
        companyId,
        deletedAt: null,
        channelListings: { some: { channel: 'site', published: true } },
        olfactoryProfile: { is: { AND: [profile, { status: 'aprovada' }] } },
      },
      select: { id: true },
    });
    await this.catalogChanged(
      tx,
      companyId,
      products.map((product) => product.id),
    );
  }

  /** catalog.updated a partir de variações (preço, promoção, publicação). */
  async catalogChangedByVariants(
    tx: Tx,
    companyId: string,
    variantIds: string[],
  ) {
    if (variantIds.length === 0) return;
    const variants = await tx.productVariant.findMany({
      where: { companyId, id: { in: variantIds } },
      select: { productId: true },
    });
    await this.catalogChanged(
      tx,
      companyId,
      variants.map((variant) => variant.productId),
    );
  }

  // ------------------------------------------------------------- equipe

  async list(
    companyId: string,
    status: OutboxEventStatus | undefined,
    page: { skip: number; take: number },
  ) {
    const where: Prisma.OutboxEventWhereInput = {
      companyId,
      ...(status ? { status } : {}),
    };
    const [items, total, grouped] = await Promise.all([
      this.prisma.outboxEvent.findMany({
        where,
        select: STAFF_FIELDS,
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.outboxEvent.count({ where }),
      this.prisma.outboxEvent.groupBy({
        by: ['status'],
        where: { companyId },
        _count: { _all: true },
      }),
    ]);
    const counts: Record<OutboxEventStatus, number> = {
      pending: 0,
      delivered: 0,
      failed: 0,
      discarded: 0,
    };
    for (const row of grouped) counts[row.status] = row._count._all;
    return { items, total, counts };
  }

  /** Evento falho volta para a fila, com as tentativas zeradas. */
  async retry(tenant: CurrentTenantContext, id: string) {
    if (!UUID.test(id)) throw notFound();
    return this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<
        {
          status: OutboxEventStatus;
          dedupeKey: string | null;
          integrationClientId: string;
        }[]
      >`
        SELECT status, dedupe_key AS "dedupeKey",
               integration_client_id AS "integrationClientId"
        FROM outbox_events
        WHERE id = ${id}::uuid AND company_id = ${tenant.companyId}::uuid
        FOR UPDATE
      `;
      if (!locked) throw notFound();
      if (locked.status !== 'failed')
        throw new AppError(
          'EVENT_NOT_FAILED',
          'Só um evento falho pode ser reenviado.',
          HttpStatus.CONFLICT,
          'status',
          { currentStatus: locked.status },
        );
      // Já há um envio pendente do mesmo assunto (catálogo coalescido): ele
      // leva o estado atual, e este fica descartado.
      const superseded =
        locked.dedupeKey !== null &&
        (await tx.outboxEvent.count({
          where: {
            integrationClientId: locked.integrationClientId,
            dedupeKey: locked.dedupeKey,
            status: 'pending',
          },
        })) > 0;
      const event = await tx.outboxEvent.update({
        where: { id },
        data: superseded
          ? {
              status: 'discarded',
              lastError: 'Substituído por um envio pendente do mesmo assunto.',
            }
          : {
              status: 'pending',
              attempts: 0,
              nextAttemptAt: new Date(),
              failedAt: null,
            },
        select: STAFF_FIELDS,
      });
      await this.audit.record(tx, {
        companyId: tenant.companyId,
        userId: tenant.userId,
        action: 'outbox_event.retried',
        entityType: 'outbox_event',
        entityId: id,
        beforeData: { status: 'failed' },
        afterData: { status: event.status },
      });
      return event;
    });
  }
}

const notFound = () =>
  new AppError(
    'EVENT_NOT_FOUND',
    'Evento não encontrado.',
    HttpStatus.NOT_FOUND,
  );
