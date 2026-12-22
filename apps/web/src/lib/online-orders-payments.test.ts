import { describe, expect, it } from 'vitest';
import {
  canConfirmRefund,
  paymentMethodLabel,
  paymentReviewText,
  paymentStateLabel,
} from './online-orders';

const ok = {
  divergence: null,
  refundReview: 'none' as const,
  refundNotifiedAt: null,
};

describe('pagamento online na tela Pedidos', () => {
  it('não pede nada quando está tudo certo', () => {
    expect(paymentReviewText(ok)).toBeNull();
    expect(canConfirmRefund(ok)).toBe(false);
  });

  it('divergência pede o estorno até ele ser confirmado', () => {
    const divergent = { ...ok, divergence: 'amount_mismatch' };
    expect(paymentReviewText(divergent)).toContain('valor pago é diferente');
    expect(canConfirmRefund(divergent)).toBe(true);
    const done = { ...divergent, refundNotifiedAt: '2026-12-22T12:00:00Z' };
    expect(paymentReviewText(done)).toBeNull();
    expect(canConfirmRefund(done)).toBe(false);
    expect(paymentStateLabel({ ...done, status: 'approved' })).toBe(
      'Estornado',
    );
  });

  it('estorno sem par: cancelar no ERP ou confirmar o do app', () => {
    const missingErp = {
      ...ok,
      refundReview: 'missing_in_erp' as const,
      refundNotifiedAt: '2026-12-22T12:00:00Z',
    };
    expect(paymentReviewText(missingErp)).toContain('Cancele o pedido');
    expect(canConfirmRefund(missingErp)).toBe(false);
    expect(
      canConfirmRefund({ ...ok, refundReview: 'missing_in_provider' }),
    ).toBe(true);
  });

  it('nomeia o meio de pagamento', () => {
    expect(paymentMethodLabel({ method: 'pix', installments: 1 })).toBe('Pix');
    expect(paymentMethodLabel({ method: 'credit_card', installments: 6 })).toBe(
      'Cartão em 6x',
    );
  });
});
