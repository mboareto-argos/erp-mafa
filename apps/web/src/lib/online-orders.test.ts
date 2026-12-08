import { describe, expect, it } from 'vitest';
import { formatCep, orderActions } from './online-orders';

const kinds = (actions: ReturnType<typeof orderActions>) =>
  actions.map((action) =>
    action.kind === 'status' ? `status:${action.status}` : action.kind,
  );

describe('orderActions', () => {
  it('pedido não pago: registrar pagamento ou cancelar', () => {
    expect(kinds(orderActions('awaiting_payment'))).toEqual([
      'payment',
      'cancel',
    ]);
    expect(kinds(orderActions('payment_failed'))).toEqual([
      'payment',
      'cancel',
    ]);
  });

  it('pago segue para preparo e envio; encomenda não envia antes de chegar', () => {
    expect(kinds(orderActions('paid'))).toEqual([
      'status:preparing',
      'status:shipped',
      'cancel',
    ]);
    expect(kinds(orderActions('paid', { hasOnOrderItems: true }))).toEqual([
      'status:preparing',
      'cancel',
    ]);
    expect(kinds(orderActions('preparing'))).toEqual([
      'status:shipped',
      'cancel',
    ]);
  });

  it('enviado vai para entregue; entregue e cancelado não têm ação', () => {
    expect(kinds(orderActions('shipped'))).toEqual([
      'status:delivered',
      'cancel',
    ]);
    expect(orderActions('delivered')).toEqual([]);
    expect(orderActions('cancelled')).toEqual([]);
  });

  it('formata o CEP', () => {
    expect(formatCep('09010000')).toBe('09010-000');
  });
});
