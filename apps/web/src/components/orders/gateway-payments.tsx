'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  canConfirmRefund,
  paymentMethodLabel,
  paymentReviewText,
  paymentStateLabel,
  type GatewayPayment,
} from '@/lib/online-orders';
import { runPaymentAction } from '@/lib/payment-gateway-client';

const money = (value: string | number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number(value),
  );
const dateTime = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));

// Fase 4, PR-D (ADR-0024): cobranças do pedido na InfinitePay. Some quando o
// pedido não tem nenhuma (pago à mão, por exemplo).
export function GatewayPayments({
  orderId,
  canManage,
  canSettle,
  onChanged,
}: {
  orderId: string;
  canManage: boolean;
  canSettle: boolean;
  onChanged: () => void;
}) {
  const [payments, setPayments] = useState<GatewayPayment[]>([]);
  const [confirming, setConfirming] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const response = await fetch(`/api/payment-gateway/orders/${orderId}`);
    const result = (await response.json().catch(() => ({}))) as
      GatewayPayment[] | { message?: string };
    if (!response.ok || !Array.isArray(result))
      throw new Error('Não foi possível carregar os pagamentos online.');
    return result;
  }, [orderId]);

  useEffect(() => {
    let active = true;
    load().then(
      (result) => active && setPayments(result),
      (cause: Error) => active && setError(cause.message),
    );
    return () => {
      active = false;
    };
  }, [load]);

  async function run(id: string, action: 'settle' | 'confirm-refund') {
    setPending(true);
    setError(undefined);
    try {
      await runPaymentAction(id, action);
      setPayments(await load());
      setConfirming(undefined);
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível salvar.',
      );
    } finally {
      setPending(false);
    }
  }

  if (payments.length === 0 && !error) return null;
  return (
    <section className="sale-detail-card sale-detail-section">
      <h3>Pagamento online</h3>
      <ul className="order-timeline">
        {payments.map((payment) => {
          const review = paymentReviewText(payment);
          const settle = canSettle && payment.awaitingSettlement;
          const refund = canManage && canConfirmRefund(payment);
          return (
            <li key={payment.id}>
              <strong>
                {paymentMethodLabel(payment)} · {money(payment.amount)} ·{' '}
                {paymentStateLabel(payment)}
              </strong>
              <span className="table-detail">
                {dateTime(payment.approvedAt ?? payment.createdAt)}
                {payment.paidAmount &&
                Number(payment.paidAmount) !== Number(payment.amount)
                  ? ` · cliente pagou ${money(payment.paidAmount)}`
                  : ''}
                {Number(payment.feeAmount) > 0
                  ? ` · taxa ${payment.feeEstimated ? 'estimada ' : ''}${money(payment.feeAmount!)}`
                  : ''}
              </span>
              {payment.approvedAt && !payment.divergence && (
                <span className="table-detail">
                  {payment.settledAt
                    ? `Dinheiro liberado em ${dateTime(payment.settledAt)}`
                    : payment.awaitingSettlement
                      ? `A receber da InfinitePay: ${money(payment.netAmount!)}`
                      : ''}
                </span>
              )}
              {payment.status === 'refused' && payment.lastError && (
                <span className="table-detail">{payment.lastError}</span>
              )}
              {review && (
                <span className="table-detail order-overdue">{review}</span>
              )}
              {(settle || refund) &&
                (confirming === payment.id ? (
                  <div className="settings-row-actions">
                    <button
                      type="button"
                      className="button button-primary compact-button"
                      disabled={pending}
                      onClick={() =>
                        run(payment.id, refund ? 'confirm-refund' : 'settle')
                      }
                    >
                      {pending
                        ? 'Salvando…'
                        : refund
                          ? 'Sim, já estornei no app'
                          : 'Sim, o dinheiro já caiu'}
                    </button>
                    <button
                      type="button"
                      className="button button-ghost compact-button"
                      onClick={() => setConfirming(undefined)}
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <div className="settings-row-actions">
                    <button
                      type="button"
                      className="button button-secondary compact-button"
                      onClick={() => setConfirming(payment.id)}
                    >
                      {refund
                        ? 'Confirmar estorno feito no app'
                        : 'Registrar dinheiro liberado'}
                    </button>
                  </div>
                ))}
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
