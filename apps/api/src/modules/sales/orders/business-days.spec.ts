import { businessDeadline } from './business-days';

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
