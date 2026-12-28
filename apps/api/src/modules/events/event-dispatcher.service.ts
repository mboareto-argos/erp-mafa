import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  WEBHOOK_HEADERS,
  webhookEventSchema,
} from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { OnlineOrdersService } from '../sales/orders/online-orders.service';
import { OutboxService } from './outbox.service';
import { nextAttemptAt } from './retry-policy';
import { signWebhook } from './webhook-signature';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ADR-0023: limites de uma execução do job (Vercel Cron, de hora em hora: ADR-0026).
export const DISPATCH_LIMITS = {
  batchSize: 20,
  maxEventsPerRun: 100,
  concurrency: 5,
  requestTimeoutMs: 8_000,
  // Para de pegar lotes novos depois disso; a função tem folga até o limite.
  runBudgetMs: 40_000,
  // Evento pego e não concluído (função interrompida) volta depois disso.
  leaseMs: 5 * MINUTE,
};

type Claimed = {
  id: string;
  integrationClientId: string;
  type: string;
  version: number;
  payload: Prisma.JsonValue;
  attempts: number;
  createdAt: Date;
};

type Outcome = { ok: boolean; statusCode: number | null; error: string | null };

export type DispatchSummary = {
  companies: number;
  ordersExpired: number;
  reservationsReleased: number;
  promotionsNotified: number;
  delivered: number;
  retrying: number;
  failed: number;
  discarded: number;
};

// Fase 3, PR-H (ADR-0013, itens 2, 3 e 9; ADR-0023). O job NÃO garante
// correção (K5): a expiração continua preguiçosa nas leituras. Ele só limpa o
// que venceu, avisa promoções que começaram ou acabaram e envia os eventos.
@Injectable()
export class EventDispatcherService {
  private readonly logger = new Logger(EventDispatcherService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OnlineOrdersService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService,
  ) {}

  /** `companyIds` restringe a execução (testes); o job roda todas. */
  async run(now = new Date(), companyIds?: string[]): Promise<DispatchSummary> {
    const startedAt = Date.now();
    const summary = emptySummary();
    // `companies` não tem RLS; o resto roda dentro da transação de cada empresa.
    const companies = await this.prisma.company.findMany({
      where: companyIds ? { id: { in: companyIds } } : undefined,
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    summary.companies = companies.length;

    for (const { id } of companies) {
      try {
        await this.prisma.withTenant(id, () => this.cleanup(id, now, summary));
      } catch (error) {
        // Uma empresa com problema não trava as outras.
        this.logger.error(
          `Limpeza falhou na empresa ${id}: ${describe(error)}`,
        );
      }
    }

    let sent = 0;
    for (const { id } of companies)
      sent += await this.drain(id, sent, startedAt, summary);
    return summary;
  }

  /** Envia o que está na fila de uma empresa, sem a limpeza do job (ADR-0027). */
  async flush(companyId: string): Promise<DispatchSummary> {
    const summary = { ...emptySummary(), companies: 1 };
    await this.drain(companyId, 0, Date.now(), summary);
    return summary;
  }

  /** Lotes de uma empresa até a fila acabar ou o limite da execução. */
  private async drain(
    companyId: string,
    alreadySent: number,
    startedAt: number,
    summary: DispatchSummary,
  ) {
    let sent = 0;
    while (
      alreadySent + sent < DISPATCH_LIMITS.maxEventsPerRun &&
      Date.now() - startedAt < DISPATCH_LIMITS.runBudgetMs
    ) {
      const batch = await this.dispatchBatch(
        companyId,
        Math.min(
          DISPATCH_LIMITS.batchSize,
          DISPATCH_LIMITS.maxEventsPerRun - alreadySent - sent,
        ),
        summary,
      );
      sent += batch;
      if (batch === 0) break;
    }
    return sent;
  }

  // ------------------------------------------------------------- limpeza

  private async cleanup(
    companyId: string,
    now: Date,
    summary: DispatchSummary,
  ) {
    summary.ordersExpired += await this.orders.expireDue(companyId, now);

    // Reserva vencida que sobrou (venda do site sem pedido, ou pedido já
    // tratado): volta ao disponível com movimento de liberação.
    const expired = await this.prisma.stockReservation.findMany({
      where: { companyId, status: 'active', expiresAt: { lte: now } },
      distinct: ['productVariantId'],
      select: { productVariantId: true },
    });
    for (const { productVariantId } of expired) {
      await this.inventory.freeExpiredReservations(
        this.prisma,
        companyId,
        productVariantId,
      );
      summary.reservationsReleased += 1;
    }

    summary.promotionsNotified += await this.notifyPromotionBoundaries(
      companyId,
      now,
    );
  }

  // Promoção agendada muda o preço do site sem nenhuma gravação.
  private async notifyPromotionBoundaries(companyId: string, now: Date) {
    const since = new Date(now.getTime() - DAY);
    const base = { companyId, channel: 'site' as const, cancelledAt: null };
    const [started, ended] = await Promise.all([
      this.prisma.productPromotion.findMany({
        where: {
          ...base,
          startNotifiedAt: null,
          startsAt: { lte: now, gt: since },
        },
        select: { id: true, productVariantId: true },
      }),
      this.prisma.productPromotion.findMany({
        where: {
          ...base,
          endNotifiedAt: null,
          endsAt: { lte: now, gt: since },
        },
        select: { id: true, productVariantId: true },
      }),
    ]);
    if (started.length === 0 && ended.length === 0) return 0;
    await this.outbox.catalogChangedByVariants(this.prisma, companyId, [
      ...started.map((promotion) => promotion.productVariantId),
      ...ended.map((promotion) => promotion.productVariantId),
    ]);
    if (started.length)
      await this.prisma.productPromotion.updateMany({
        where: { id: { in: started.map((promotion) => promotion.id) } },
        data: { startNotifiedAt: now },
      });
    if (ended.length)
      await this.prisma.productPromotion.updateMany({
        where: { id: { in: ended.map((promotion) => promotion.id) } },
        data: { endNotifiedAt: now },
      });
    return started.length + ended.length;
  }

  // -------------------------------------------------------------- envio

  /** Pega um lote, envia fora da transação e grava o resultado. */
  private async dispatchBatch(
    companyId: string,
    limit: number,
    summary: DispatchSummary,
  ) {
    const claimed = await this.prisma.withTenant(companyId, () =>
      this.claim(companyId, limit, summary),
    );
    if (claimed.events.length === 0) return 0;

    const outcomes = new Map<string, Outcome>();
    const queue = [...claimed.events];
    const workers = Array.from(
      { length: Math.min(DISPATCH_LIMITS.concurrency, queue.length) },
      async () => {
        for (let event = queue.shift(); event; event = queue.shift()) {
          const client = claimed.clients.get(event.integrationClientId);
          outcomes.set(
            event.id,
            client
              ? await this.send(event, client)
              : {
                  ok: false,
                  statusCode: null,
                  error: 'Credencial sem endereço de webhook.',
                },
          );
        }
      },
    );
    await Promise.all(workers);

    await this.prisma.withTenant(companyId, async () => {
      const now = new Date();
      for (const event of claimed.events) {
        const outcome = outcomes.get(event.id)!;
        const pendingOnly = { id: event.id, status: 'pending' as const };
        if (outcome.ok) {
          await this.prisma.outboxEvent.updateMany({
            where: pendingOnly,
            data: {
              status: 'delivered',
              deliveredAt: now,
              lastStatusCode: outcome.statusCode,
              lastError: null,
            },
          });
          summary.delivered += 1;
          continue;
        }
        const next = nextAttemptAt(event.attempts, now);
        await this.prisma.outboxEvent.updateMany({
          where: pendingOnly,
          data: next
            ? {
                nextAttemptAt: next,
                lastStatusCode: outcome.statusCode,
                lastError: outcome.error,
              }
            : {
                status: 'failed',
                failedAt: now,
                lastStatusCode: outcome.statusCode,
                lastError: outcome.error,
              },
        });
        if (next) summary.retrying += 1;
        else {
          summary.failed += 1;
          // ADR-0016: evento falho gera alerta no log de erros.
          this.logger.error(
            `Evento ${event.id} (${event.type}) falhou depois de ${event.attempts} tentativas: ${outcome.error}`,
          );
        }
      }
    });
    return claimed.events.length;
  }

  private async claim(
    companyId: string,
    limit: number,
    summary: DispatchSummary,
  ) {
    const now = new Date();
    // Sem destino válido (credencial revogada ou webhook removido): o
    // evento é descartado, nunca enviado a quem não deve mais receber.
    summary.discarded += await this.prisma.$executeRaw`
      UPDATE outbox_events e
         SET status = 'discarded',
             last_error = 'Credencial revogada ou sem endereço de webhook.'
        FROM integration_clients c
       WHERE c.id = e.integration_client_id
         AND e.company_id = ${companyId}::uuid
         AND e.status = 'pending'
         AND (c.revoked_at IS NOT NULL OR c.webhook_url IS NULL)
    `;
    const lease = new Date(now.getTime() + DISPATCH_LIMITS.leaseMs);
    // SKIP LOCKED: duas execuções simultâneas nunca pegam o mesmo evento, e
    // o prazo de concessão devolve à fila o que ficou sem resultado.
    const events = await this.prisma.$queryRaw<Claimed[]>`
      UPDATE outbox_events
         SET attempts = attempts + 1,
             last_attempt_at = ${now},
             next_attempt_at = ${lease}
       WHERE id IN (
         SELECT id FROM outbox_events
          WHERE company_id = ${companyId}::uuid
            AND status = 'pending'
            AND next_attempt_at <= ${now}
          ORDER BY next_attempt_at, created_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
       )
      RETURNING id, integration_client_id AS "integrationClientId", type,
                version, payload, attempts, created_at AS "createdAt"
    `;
    const clientIds = [...new Set(events.map((e) => e.integrationClientId))];
    const clients = await this.prisma.integrationClient.findMany({
      where: {
        companyId,
        id: { in: clientIds },
        revokedAt: null,
        webhookUrl: { not: null },
      },
      select: { id: true, webhookUrl: true, webhookSecret: true },
    });
    return {
      events,
      clients: new Map(
        clients.map((client) => [
          client.id,
          { url: client.webhookUrl!, secret: client.webhookSecret! },
        ]),
      ),
    };
  }

  private async send(
    event: Claimed,
    client: { url: string; secret: string },
  ): Promise<Outcome> {
    const parsed = webhookEventSchema.safeParse({
      id: event.id,
      type: event.type,
      version: event.version,
      occurredAt: event.createdAt.toISOString(),
      data: event.payload,
    });
    if (!parsed.success)
      return {
        ok: false,
        statusCode: null,
        error: 'Evento fora do contrato; não enviado.',
      };
    const body = JSON.stringify(parsed.data);
    const timestamp = Math.floor(Date.now() / 1000);
    try {
      const response = await fetch(client.url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(DISPATCH_LIMITS.requestTimeoutMs),
        headers: {
          'content-type': 'application/json',
          'user-agent': 'erp-mafa-webhooks/1',
          [WEBHOOK_HEADERS.eventId]: event.id,
          [WEBHOOK_HEADERS.eventType]: event.type,
          [WEBHOOK_HEADERS.timestamp]: String(timestamp),
          [WEBHOOK_HEADERS.signature]: `v1=${signWebhook(client.secret, timestamp, event.id, body)}`,
        },
        body,
      });
      await response.body?.cancel();
      const ok = response.status >= 200 && response.status < 300;
      return {
        ok,
        statusCode: response.status,
        error: ok ? null : `Resposta HTTP ${response.status}.`,
      };
    } catch (error) {
      return { ok: false, statusCode: null, error: describe(error) };
    }
  }
}

const emptySummary = (): DispatchSummary => ({
  companies: 0,
  ordersExpired: 0,
  reservationsReleased: 0,
  promotionsNotified: 0,
  delivered: 0,
  retrying: 0,
  failed: 0,
  discarded: 0,
});

function describe(error: unknown) {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') return 'Sem resposta no tempo limite.';
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    return (cause ? `${error.message} (${cause})` : error.message).slice(
      0,
      300,
    );
  }
  try {
    return JSON.stringify(error).slice(0, 300);
  } catch {
    return 'Erro desconhecido.';
  }
}
