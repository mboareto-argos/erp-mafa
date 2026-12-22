'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { notify } from '@/components/ui/toaster';
import { runPaymentAction } from '@/lib/payment-gateway-client';

export type ToSettle = {
  total: string;
  items: Array<{
    id: string;
    orderNumber: number;
    approvedAt: string;
    installments: number | null;
    feeEstimated: boolean;
    amount: string;
  }>;
};

const money = (value: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number(value),
  );
const date = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));

// Fase 4, PR-D (ADR-0024, item 7): cartão aprovado cujo dinheiro ainda não
// caiu. O aviso da InfinitePay baixa sozinho; o botão é para quando ele falta.
export function ToSettleCard({
  toSettle,
  canSettle,
}: {
  toSettle: ToSettle;
  canSettle: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string>();
  const [pending, setPending] = useState(false);

  async function settle(id: string) {
    setPending(true);
    try {
      await runPaymentAction(id, 'settle');
      notify.success('Dinheiro liberado registrado');
      setConfirming(undefined);
      router.refresh();
    } catch (cause) {
      notify.error(
        'Não foi possível registrar',
        cause instanceof Error ? cause.message : undefined,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="data-card" aria-labelledby="to-settle">
      <div className="data-card-heading">
        <div>
          <h2 id="to-settle">
            A receber da InfinitePay: {money(toSettle.total)}
          </h2>
          <p>
            Vendas no cartão do site, já sem a taxa. Costuma cair em 1 dia útil.
          </p>
        </div>
      </div>
      <div className="settings-entity-list to-settle-list">
        {toSettle.items.map((item) => (
          <div key={item.id} className="settings-entity-row">
            <div>
              <strong>
                Pedido #{item.orderNumber} · {money(item.amount)}
              </strong>
              <small>
                Aprovado em {date(item.approvedAt)} · {item.installments ?? 1}x
                {item.feeEstimated ? ' · taxa estimada' : ''}
              </small>
            </div>
            {canSettle && (
              <div className="settings-row-actions">
                {confirming === item.id ? (
                  <>
                    <button
                      type="button"
                      className="button button-primary compact-button"
                      disabled={pending}
                      onClick={() => settle(item.id)}
                    >
                      Sim, já caiu
                    </button>
                    <button
                      type="button"
                      className="button button-ghost compact-button"
                      onClick={() => setConfirming(undefined)}
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="button button-secondary compact-button"
                    onClick={() => setConfirming(item.id)}
                  >
                    Já caiu
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
