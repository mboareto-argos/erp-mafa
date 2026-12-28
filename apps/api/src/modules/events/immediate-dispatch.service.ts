import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { waitUntil } from '@vercel/functions';
import { PrismaService } from '../../prisma/prisma.service';
import { EventDispatcherService } from './event-dispatcher.service';

type Running = { again: boolean; done: Promise<void> };

// ADR-0027: envia os eventos logo depois do commit, sem segurar a resposta.
// O job de hora em hora continua como rede de segurança: o que falhar aqui
// fica pendente na outbox.
@Injectable()
export class ImmediateDispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImmediateDispatchService.name);
  private readonly running = new Map<string, Running>();
  private stopListening?: () => void;

  // Desligado nos testes, que medem a fila antes do envio; ligado por eles
  // quando o assunto é este serviço.
  enabled = process.env.NODE_ENV !== 'test';

  constructor(
    private readonly prisma: PrismaService,
    private readonly dispatcher: EventDispatcherService,
  ) {}

  onModuleInit() {
    this.stopListening = this.prisma.onEventsCommitted((companyId) => {
      if (this.enabled) this.schedule(companyId);
    });
  }

  async onModuleDestroy() {
    this.stopListening?.();
    await this.idle();
  }

  /** Espera os envios em andamento terminarem. */
  async idle() {
    await Promise.all([...this.running.values()].map((item) => item.done));
  }

  /**
   * Um envio por empresa de cada vez. Mudança que chega durante o envio pede
   * mais uma passada, em vez de abrir outra em paralelo.
   */
  private schedule(companyId: string) {
    let item = this.running.get(companyId);
    if (item) item.again = true;
    else {
      item = { again: false, done: Promise.resolve() };
      this.running.set(companyId, item);
      item.done = this.work(companyId, item);
    }
    // No Vercel, mantém a função viva até o envio acabar, mesmo com a
    // resposta já entregue. Fora dele, não faz nada.
    waitUntil(item.done);
  }

  private async work(companyId: string, item: Running) {
    try {
      do {
        item.again = false;
        await this.dispatcher.flush(companyId);
      } while (item.again);
    } catch (error) {
      this.logger.error(
        `Envio imediato falhou na empresa ${companyId}: ${error instanceof Error ? error.name : 'erro desconhecido'}. O job agendado tenta de novo.`,
      );
    } finally {
      this.running.delete(companyId);
    }
  }
}
