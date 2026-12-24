import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  WEBHOOK_HEADERS,
  WEBHOOK_TOLERANCE_SECONDS,
  webhookEventSchema,
  webhookSignedContent,
  type WebhookEvent,
} from '@erp-mafa/storefront-contracts';

// Recebimento dos avisos do ERP (ADR-0025, itens 26 a 28). Nada aqui grava em
// log o corpo, a assinatura ou o segredo.

export interface WebhookInbox {
  /** Registra a chegada. `done`: já concluído antes. */
  receive(eventId: string, type: string): Promise<'pending' | 'done'>;
  complete(eventId: string): Promise<void>;
}

export type WebhookResult = {
  status: 200 | 400 | 401 | 503;
  resultado:
    | 'concluido'
    | 'repetido'
    | 'assinatura_invalida'
    | 'carimbo_vencido'
    | 'fora_do_contrato'
    | 'falha_no_efeito';
};

const SIGNATURE = /^v1=([0-9a-f]{64})$/;

function validSignature(secret: string, signed: string, header: string) {
  const received = SIGNATURE.exec(header)?.[1];
  if (!received) return false;
  const expected = createHmac('sha256', secret).update(signed).digest();
  return timingSafeEqual(expected, Buffer.from(received, 'hex'));
}

export async function receiveWebhook(input: {
  headers: Headers;
  rawBody: string;
  secret: string;
  inbox: WebhookInbox;
  effect: (event: WebhookEvent) => void | Promise<void>;
  onFailure?: (error: unknown) => void;
  now?: number;
}): Promise<WebhookResult> {
  const header = (name: string) => input.headers.get(name) ?? '';
  const eventId = header(WEBHOOK_HEADERS.eventId);
  const timestamp = header(WEBHOOK_HEADERS.timestamp);

  // 1. Assinatura, sobre o corpo cru.
  const signed = webhookSignedContent(timestamp, eventId, input.rawBody);
  if (!validSignature(input.secret, signed, header(WEBHOOK_HEADERS.signature)))
    return { status: 401, resultado: 'assinatura_invalida' };

  // 2. Carimbo de tempo: um aviso capturado não serve depois.
  const age = Math.abs((input.now ?? Date.now()) / 1000 - Number(timestamp));
  if (!/^\d+$/.test(timestamp) || age > WEBHOOK_TOLERANCE_SECONDS)
    return { status: 401, resultado: 'carimbo_vencido' };

  // 3. Contrato, com o corpo igual ao que os cabeçalhos anunciam.
  const event = parseEvent(input.rawBody);
  if (
    !event ||
    event.id !== eventId ||
    event.type !== header(WEBHOOK_HEADERS.eventType)
  )
    return { status: 400, resultado: 'fora_do_contrato' };

  // 4. Inbox, efeito e só então a conclusão. Qualquer falha responde erro, e
  // o ERP tenta de novo (ADR-0023); por isso o efeito precisa ser repetível.
  try {
    if ((await input.inbox.receive(event.id, event.type)) === 'done')
      return { status: 200, resultado: 'repetido' };
    await input.effect(event);
    await input.inbox.complete(event.id);
    return { status: 200, resultado: 'concluido' };
  } catch (error) {
    input.onFailure?.(error);
    return { status: 503, resultado: 'falha_no_efeito' };
  }
}

function parseEvent(rawBody: string) {
  try {
    return webhookEventSchema.safeParse(JSON.parse(rawBody)).data ?? null;
  } catch {
    return null;
  }
}
