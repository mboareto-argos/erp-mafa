import { Prisma } from '@prisma/client';
import {
  finalSitePrice,
  referencePrice,
  sitePriceAt,
  type PriceRow,
  type PromotionRow,
} from './channel-price';

const D = (value: string | number) => new Prisma.Decimal(value);
const day = (n: number) => new Date(Date.UTC(2026, 10, 1) + n * 86_400_000);
const store = (price: number, from: number, deleted?: number): PriceRow => ({
  channel: null,
  salePrice: D(price),
  effectiveFrom: day(from),
  deletedAt: deleted === undefined ? null : day(deleted),
});
const site = (price: number, from: number, deleted?: number): PriceRow => ({
  ...store(price, from, deleted),
  channel: 'site',
});
const promo = (
  price: number,
  start: number,
  end: number,
  cancelled?: number,
): PromotionRow => ({
  promoPrice: D(price),
  startsAt: day(start),
  endsAt: day(end),
  cancelledAt: cancelled === undefined ? null : day(cancelled),
});

describe('preço do site e preço de referência (ADR-0018)', () => {
  it('o site usa o preço próprio e volta ao da loja quando ele é tirado', () => {
    const rows = [store(300, 0), site(280, 10, 20)];
    expect(sitePriceAt(rows, day(5))?.toString()).toBe('300');
    expect(sitePriceAt(rows, day(15))?.toString()).toBe('280');
    expect(sitePriceAt(rows, day(25))?.toString()).toBe('300');
  });

  it('referência é o menor preço praticado nos 30 dias antes do início', () => {
    // Loja a 300 desde o dia 0; site a 270 dos dias 40 a 50; promoção no dia 60.
    const rows = [store(300, 0), site(270, 40, 50)];
    expect(referencePrice(rows, [], day(60))?.toString()).toBe('270');
    // Promoção no dia 85: a janela (55 a 85) não pega o 270.
    expect(referencePrice(rows, [], day(85))?.toString()).toBe('300');
  });

  it('conta promoções anteriores na janela, até o cancelamento', () => {
    const rows = [store(300, 0)];
    expect(
      referencePrice(rows, [promo(199, 40, 45)], day(60))?.toString(),
    ).toBe('199');
    // Cancelada antes de começar: nunca foi praticada.
    expect(
      referencePrice(rows, [promo(199, 40, 45, 39)], day(60))?.toString(),
    ).toBe('300');
  });

  it('sem 30 dias de histórico não há referência', () => {
    expect(referencePrice([store(300, 50)], [], day(60))).toBeNull();
  });

  it('preço final: promoção válida, com "de" só se houver desconto real', () => {
    const rows = [store(300, 0)];
    const final = finalSitePrice(rows, [promo(249.9, 60, 70)], day(65));
    expect(final?.price.toString()).toBe('249.9');
    expect(final?.referencePrice?.toString()).toBe('300');
    expect(final?.promotionEndsAt).toEqual(day(70));

    // Fora do período, volta sozinho ao preço do canal.
    expect(finalSitePrice(rows, [promo(249.9, 60, 70)], day(71))).toEqual({
      price: D(300),
      referencePrice: null,
      promotionEndsAt: null,
    });

    // Promoção a um preço acima do menor praticado: sem "de/por".
    const noDiscount = finalSitePrice(
      [store(300, 0), site(200, 45, 55)],
      [promo(250, 60, 70)],
      day(65),
    );
    expect(noDiscount?.price.toString()).toBe('250');
    expect(noDiscount?.referencePrice).toBeNull();

    // Cancelada no meio: termina no cancelamento.
    expect(
      finalSitePrice(
        rows,
        [promo(249.9, 60, 70, 63)],
        day(64),
      )?.price.toString(),
    ).toBe('300');
  });

  it('sem preço nenhum, não há preço final', () => {
    expect(finalSitePrice([], [], day(1))).toBeNull();
  });
});
