import { businessDeadline, deliveryWindow } from './business-days';

describe('deliveryWindow (D19)', () => {
  it('sem encomenda, o prazo da empresa; com encomenda, até 15 dias úteis', () => {
    const company = { deliveryMinDays: 5, deliveryMaxDays: 10 };
    expect(deliveryWindow(company, false)).toEqual({
      minBusinessDays: 5,
      maxBusinessDays: 10,
    });
    expect(deliveryWindow(company, true)).toEqual({
      minBusinessDays: 5,
      maxBusinessDays: 15,
    });
  });

  it('a encomenda nunca promete menos que o prazo normal', () => {
    expect(
      deliveryWindow({ deliveryMinDays: 10, deliveryMaxDays: 20 }, true),
    ).toEqual({ minBusinessDays: 10, maxBusinessDays: 20 });
  });
});

describe('businessDeadline (D19)', () => {
  it('conta só dias úteis e termina no fim do dia em São Paulo', () => {
    // Terça, 08/12/2026, 10h em São Paulo.
    const paidAt = new Date('2026-12-08T13:00:00Z');
    // 15 dias úteis: 09/12 (qua) ... 29/12 (ter).
    expect(businessDeadline(paidAt, 15).toISOString()).toBe(
      '2026-12-30T02:59:59.999Z',
    );
    expect(businessDeadline(paidAt, 1).toISOString()).toBe(
      '2026-12-10T02:59:59.999Z',
    );
  });

  it('pula o fim de semana e usa a data local, não a UTC', () => {
    // Sexta, 11/12/2026, 23h em São Paulo (já sábado em UTC).
    const paidAt = new Date('2026-12-12T02:00:00Z');
    // Próximo dia útil: segunda, 14/12.
    expect(businessDeadline(paidAt, 1).toISOString()).toBe(
      '2026-12-15T02:59:59.999Z',
    );
  });
});
