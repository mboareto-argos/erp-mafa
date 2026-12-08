import { describe, expect, it } from 'vitest';
import { eventStatusLabel, eventSummary } from './integrations';

describe('eventos do site', () => {
  it('resume o evento de pedido e o de catálogo em português', () => {
    expect(
      eventSummary({
        type: 'order.status_changed',
        payload: { number: 1001, status: 'shipped', previousStatus: 'paid' },
      }),
    ).toBe('Pedido #1001: enviado');
    expect(
      eventSummary({
        type: 'catalog.updated',
        payload: { productId: 'p1', slug: 'oud-royal' },
      }),
    ).toBe('Catálogo: oud-royal');
    expect(eventSummary({ type: 'outro.tipo', payload: {} })).toBe(
      'outro.tipo',
    );
  });

  it('rotula os estados', () => {
    expect(eventStatusLabel('failed')).toBe('Falhou');
    expect(eventStatusLabel('delivered')).toBe('Entregue');
  });
});
