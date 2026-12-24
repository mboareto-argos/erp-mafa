import { createHmac, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { receiveWebhook, type WebhookInbox } from './webhook';

const secret = `whsec_${'a'.repeat(43)}`;
const now = Date.parse('2026-12-24T12:00:00.000Z');

const catalogEvent = () => ({
  id: randomUUID(),
  type: 'catalog.updated',
  version: 1,
  occurredAt: '2026-12-24T12:00:00.000Z',
  data: { productId: randomUUID(), slug: 'asad' },
});

function memoryInbox() {
  const rows = new Map<string, boolean>();
  const inbox: WebhookInbox = {
    receive: async (id) => {
      const done = rows.get(id) ?? false;
      rows.set(id, done);
      return done ? 'done' : 'pending';
    },
    complete: async (id) => void rows.set(id, true),
  };
  return { rows, inbox };
}

function setup() {
  const { rows, inbox } = memoryInbox();
  const effect = vi.fn();
  const send = (
    body: unknown,
    {
      key = secret,
      at = now,
      headers = {},
      tamper = (raw: string) => raw,
    }: {
      key?: string;
      at?: number;
      headers?: Record<string, string>;
      tamper?: (raw: string) => string;
    } = {},
  ) => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    const event = typeof body === 'string' ? {} : (body as { id?: string });
    const id = event.id ?? randomUUID();
    const timestamp = String(Math.floor(at / 1000));
    const signature = createHmac('sha256', key)
      .update(`${timestamp}.${id}.${raw}`)
      .digest('hex');
    return receiveWebhook({
      headers: new Headers({
        'x-mafa-event-id': id,
        'x-mafa-event-type': 'catalog.updated',
        'x-mafa-timestamp': timestamp,
        'x-mafa-signature': `v1=${signature}`,
        ...headers,
      }),
      rawBody: tamper(raw),
      secret,
      inbox,
      effect,
      now,
    });
  };
  return { rows, inbox, effect, send };
}

describe('avisos do ERP', () => {
  it('aceita o aviso certo, aplica o efeito e só então conclui', async () => {
    const { rows, effect, send } = setup();
    const event = catalogEvent();
    effect.mockImplementation(() => expect(rows.get(event.id)).toBe(false));
    expect(await send(event)).toEqual({ status: 200, resultado: 'concluido' });
    expect(effect).toHaveBeenCalledWith(event);
    expect(rows.get(event.id)).toBe(true);
  });

  it('repetido não tem novo efeito', async () => {
    const { effect, send } = setup();
    const event = catalogEvent();
    await send(event);
    expect(await send(event)).toEqual({ status: 200, resultado: 'repetido' });
    expect(effect).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['segredo errado', { key: `whsec_${'b'.repeat(43)}` }],
    ['corpo trocado', { tamper: (raw: string) => `${raw} ` }],
    ['sem assinatura', { headers: { 'x-mafa-signature': '' } }],
    ['formato estranho', { headers: { 'x-mafa-signature': 'v1=zz' } }],
    ['id trocado', { headers: { 'x-mafa-event-id': randomUUID() } }],
  ])('recusa assinatura inválida: %s', async (_name, options) => {
    const { rows, effect, send } = setup();
    expect(await send(catalogEvent(), options)).toEqual({
      status: 401,
      resultado: 'assinatura_invalida',
    });
    expect(rows.size).toBe(0);
    expect(effect).not.toHaveBeenCalled();
  });

  it('recusa carimbo com mais de 5 minutos, para trás ou para a frente', async () => {
    const { rows, send } = setup();
    for (const minutes of [-6, 6])
      expect(
        await send(catalogEvent(), { at: now + minutes * 60_000 }),
      ).toEqual({ status: 401, resultado: 'carimbo_vencido' });
    expect((await send(catalogEvent(), { at: now - 299_000 })).status).toBe(
      200,
    );
    expect(rows.size).toBe(1);
  });

  it.each([
    ['não é JSON', 'oi'],
    ['campo a mais', { ...catalogEvent(), preco: 1 }],
    ['versão desconhecida', { ...catalogEvent(), version: 2 }],
  ])('recusa corpo fora do contrato: %s', async (_name, body) => {
    const { rows, send } = setup();
    expect(await send(body)).toEqual({
      status: 400,
      resultado: 'fora_do_contrato',
    });
    expect(rows.size).toBe(0);
  });

  it('recusa tipo diferente do anunciado no cabeçalho', async () => {
    const { send } = setup();
    expect(
      await send(catalogEvent(), {
        headers: { 'x-mafa-event-type': 'order.status_changed' },
      }),
    ).toEqual({ status: 400, resultado: 'fora_do_contrato' });
  });

  it('falha no efeito responde erro, e o reenvio tenta de novo', async () => {
    const { effect, send } = setup();
    const event = catalogEvent();
    effect.mockRejectedValueOnce(new Error('cache fora do ar'));
    expect(await send(event)).toEqual({
      status: 503,
      resultado: 'falha_no_efeito',
    });
    expect(await send(event)).toEqual({ status: 200, resultado: 'concluido' });
    expect(effect).toHaveBeenCalledTimes(2);
  });
});
