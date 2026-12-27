import { describe, expect, it } from 'vitest';
import { item, variant } from '@/test/items';
import {
  addEntry,
  cartDelivery,
  cartTotals,
  matchCart,
  parseCart,
  swapVariant,
  type CartEntry,
} from './cart';
import { checkoutSchema, customerSchema, statusInfo, validCpf } from './order';
import { describeFailure } from './server/diagnostics';
import { emailSenderFromEnv, resendSender } from './server/email';
import { siteUrl } from './site';

const small = variant({ id: 'a', price: '50.10', volumeMl: '5' });
const big = variant({
  id: 'b',
  price: '199.90',
  referencePrice: '250.00',
  delivery: { minBusinessDays: 10, maxBusinessDays: 15 },
});
const product = item('al-noble', { variants: [small, big] });
const entry = (variantId: string, quantity = 1): CartEntry => ({
  variantId,
  slug: 'al-noble',
  name: 'Al Noble',
  quantity,
  seen: '1',
});

describe('sacola', () => {
  it('conteúdo estragado vira sacola vazia', () => {
    expect(parseCart('{')).toEqual([]);
    expect(parseCart('{"a":1}')).toEqual([]);
    expect(parseCart(JSON.stringify([null, { variantId: 1 }]))).toEqual([]);
    expect(parseCart(JSON.stringify([entry('a')]))).toEqual([entry('a')]);
  });
  it('soma a mesma variação até o limite', () => {
    expect(addEntry([entry('a', 2)], entry('a', 2), 3)).toEqual([
      entry('a', 3),
    ]);
  });
  it('trocar para um tamanho que já está na sacola junta as linhas', () => {
    const next = swapVariant([entry('a', 1), entry('b', 1)], 'a', big);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ variantId: 'b', quantity: 2 });
  });
  it('soma sem erro de centavos, com o maior prazo', () => {
    const { lines, gone } = matchCart(
      [entry('a', 3), entry('b', 1), entry('sumiu')],
      [product],
    );
    expect(gone.map((e) => e.variantId)).toEqual(['sumiu']);
    expect(cartTotals(lines)).toEqual({
      count: 4,
      full: 400.3,
      discount: 50.1,
      total: 350.2,
    });
    expect(cartDelivery(lines)).toEqual({
      minBusinessDays: 10,
      maxBusinessDays: 15,
    });
  });
});

describe('checkout', () => {
  it('confere CPF e contato', () => {
    expect(validCpf('529.982.247-25')).toBe(true);
    expect(validCpf('111.111.111-11')).toBe(false);
    expect(validCpf('529.982.247-24')).toBe(false);
    const base = {
      name: 'Ana Lima',
      email: ' Ana@Example.test ',
      whatsapp: '(11) 98765-4321',
      cpf: '',
    };
    expect(customerSchema.parse(base)).toMatchObject({
      email: 'ana@example.test',
      whatsapp: '11987654321',
    });
    expect(customerSchema.safeParse({ ...base, name: 'Ana' }).success).toBe(
      false,
    );
  });
  it('não aceita pedido sem itens', () => {
    expect(checkoutSchema.safeParse({ lines: [] }).success).toBe(false);
  });
  it('só diz pago com o estado do ERP', () => {
    const title = (review: boolean, confirming: boolean) =>
      statusInfo('awaiting_payment', { review, confirming }).title;
    for (const text of [title(false, true), title(true, true)])
      expect(text).not.toMatch(/confirmado|pago/i);
    expect(statusInfo('paid').title).toBe('Pagamento confirmado');
  });
});

describe('e-mail e ambiente', () => {
  const message = {
    to: 'ana@example.test',
    subject: 's',
    html: 'h',
    text: 't',
    idempotencyKey: 'pago/1/1',
  };
  it('envia pelo Resend com a chave de repetição', async () => {
    let request: Request | undefined;
    await resendSender({ apiKey: 're_x', from: 'Loja <a@b.test>' }, (async (
      url: string,
      init: RequestInit,
    ) => {
      request = new Request(url, init);
      return Response.json({ id: '1' });
    }) as typeof fetch).send(message);
    expect(request?.headers.get('idempotency-key')).toBe('pago/1/1');
    expect(await request?.json()).toMatchObject({ to: ['ana@example.test'] });
  });
  it('erro do provedor não leva o destinatário', async () => {
    const sender = resendSender(
      { apiKey: 're_x', from: 'a@b.test' },
      (async () =>
        Response.json(
          { message: 'ana@example.test bloqueado' },
          { status: 422 },
        )) as typeof fetch,
    );
    await expect(sender.send(message)).rejects.toThrow(
      'Provedor de e-mail respondeu 422',
    );
    expect(emailSenderFromEnv({ NODE_ENV: 'test' })).toBeNull();
  });
  it('log não mostra e-mail nem os valores da consulta', () => {
    expect(describeFailure(new Error('falha de ana@example.test'))).toBe(
      'Error: falha de [e-mail]',
    );
    const error = Object.assign(new Error('data: { street: "Rua X" }'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    expect(describeFailure(error)).toBe('PrismaClientKnownRequestError P2002');
  });
  it('endereço fixo do projeto ou da branch, nunca o de cada deploy', () => {
    const env = {
      NODE_ENV: 'test' as const,
      VERCEL_URL: 'deploy.vercel.app',
      VERCEL_BRANCH_URL: 'branch.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'loja.vercel.app',
    };
    expect(siteUrl({ ...env, VERCEL_ENV: 'production' }).host).toBe(
      'loja.vercel.app',
    );
    expect(siteUrl({ ...env, VERCEL_ENV: 'preview' }).host).toBe(
      'branch.vercel.app',
    );
  });
});
