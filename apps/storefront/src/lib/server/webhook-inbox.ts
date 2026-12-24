import 'server-only';
import type { PrismaClient } from '@/generated/prisma/client';
import type { WebhookInbox } from './webhook';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export function prismaInbox(
  db: Pick<PrismaClient, 'webhookInbox'>,
): WebhookInbox {
  return {
    async receive(eventId, type) {
      const { count } = await db.webhookInbox.createMany({
        data: [{ eventId, type }],
        skipDuplicates: true,
      });
      if (count === 1) return 'pending';
      const { completedAt } = await db.webhookInbox.update({
        where: { eventId },
        data: { attempts: { increment: 1 } },
        select: { completedAt: true },
      });
      return completedAt ? 'done' : 'pending';
    },
    async complete(eventId) {
      const now = Date.now();
      await db.webhookInbox.update({
        where: { eventId },
        data: { completedAt: new Date(now) },
      });
      // Depois de 5 minutos o carimbo já barra a repetição; 30 dias servem só
      // para investigação.
      await db.webhookInbox.deleteMany({
        where: { completedAt: { lt: new Date(now - RETENTION_MS) } },
      });
    },
  };
}
