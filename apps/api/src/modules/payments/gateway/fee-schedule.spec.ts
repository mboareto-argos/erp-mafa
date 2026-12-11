import { Prisma } from '@prisma/client';
import { estimateFee, feeScheduleSchema } from './fee-schedule';

// Tabela da InfinitePay no plano de 1 dia útil (seção 5 do plano): Pix
// grátis, crédito à vista 4,20%, 2x 6,09%, 3x 7,01%.
const schedule = feeScheduleSchema.parse({
  pix: { rate: 0 },
  credit_card: {
    '1': { rate: 4.2 },
    '2': { rate: 6.09 },
    '3': { rate: 7.01 },
  },
});
const amount = new Prisma.Decimal('200.00');

describe('estimateFee (D27)', () => {
  it('usa a taxa do meio e das parcelas', () => {
    expect(estimateFee(schedule, 'pix', null, amount)?.toFixed(2)).toBe('0.00');
    expect(estimateFee(schedule, 'credit_card', 1, amount)?.toFixed(2)).toBe(
      '8.40',
    );
    expect(estimateFee(schedule, 'credit_card', 3, amount)?.toFixed(2)).toBe(
      '14.02',
    );
  });

  it('soma o valor fixo e arredonda em centavos', () => {
    const withFixed = feeScheduleSchema.parse({
      pix: { rate: 0.99, fixed: 0.2 },
      credit_card: { '1': { rate: 4.98 } },
    });
    // 0,99% de 199,99 = 1,979901 → 1,98 + 0,20
    expect(
      estimateFee(
        withFixed,
        'pix',
        null,
        new Prisma.Decimal('199.99'),
      )?.toFixed(2),
    ).toBe('2.18');
  });

  it('devolve nulo quando a tabela não cobre as parcelas ou o meio', () => {
    expect(estimateFee(schedule, 'credit_card', 6, amount)).toBeNull();
    expect(estimateFee(schedule, null, null, amount)).toBeNull();
  });

  it('exige a taxa do crédito à vista', () => {
    expect(
      feeScheduleSchema.safeParse({
        pix: { rate: 0 },
        credit_card: { '2': { rate: 6 } },
      }).success,
    ).toBe(false);
  });
});
