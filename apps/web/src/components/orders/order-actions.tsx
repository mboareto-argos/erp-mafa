'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { GatewayPayments } from './gateway-payments';
import { AppIcon } from '@/components/layout/app-icon';
import { CurrencyInput } from '@/components/ui/currency-input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  formatCep,
  ORDER_STATUS_LABELS,
  orderActions,
  type OrderAction,
  type OrderStatus,
} from '@/lib/online-orders';

export type OrderListItem = {
  id: string;
  number: number;
  externalReference: string;
  status: OrderStatus;
  customerName: string;
  shippingCity: string;
  expiresAt: string | null;
  createdAt: string;
  paidAt: string | null;
  total: string;
  itemCount: number;
  hasOnOrderItems: boolean;
  isGift: boolean;
  backorderDueAt: string | null;
  backorderOverdue: boolean;
};

type Method = { id: string; name: string };

type OrderDetail = OrderListItem & {
  customerEmail: string;
  customerWhatsapp: string;
  customerCpf: string | null;
  shippingCep: string;
  shippingStreet: string;
  shippingNumber: string;
  shippingComplement: string | null;
  shippingDistrict: string;
  shippingState: string;
  giftMessage: string | null;
  cancelReason: string | null;
  sale: {
    id: string;
    status: string;
    total: string;
    items: Array<{
      id: string;
      name: string;
      variant: string;
      quantity: string;
      unitPrice: string;
      fulfillment: 'reserved' | 'on_order' | null;
      purchaseItemId: string | null;
      purchase: {
        id: string;
        status: string;
        supplierName: string | null;
      } | null;
    }>;
  };
  advance: {
    balance: string;
    movements: Array<{
      id: string;
      type: 'credit' | 'consume' | 'refund' | 'refund_after_sale';
      amount: string;
      feeAmount: string;
      reference: string | null;
      reason: string | null;
      occurredAt: string;
    }>;
  };
  history: Array<{
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    actor: 'channel' | 'staff' | 'system';
    changedByName: string | null;
    reason: string | null;
    createdAt: string;
  }>;
};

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
const movementLabels: Record<
  OrderDetail['advance']['movements'][number]['type'],
  string
> = {
  credit: 'Pagamento recebido',
  consume: 'Usado na venda',
  refund: 'Reembolso',
  refund_after_sale: 'Reembolso após a venda',
};
const actorLabel = (item: OrderDetail['history'][number]) =>
  item.actor === 'channel'
    ? 'Site'
    : item.actor === 'system'
      ? 'Sistema'
      : (item.changedByName ?? 'Equipe');

type Mode = 'view' | 'payment' | 'cancel';

const purchaseStatus: Record<string, string> = {
  draft: 'em rascunho',
  ordered: 'pedida',
  partially_received: 'recebida em parte',
  received: 'recebida',
  cancelled: 'cancelada',
};

type BackorderOptions = {
  items: Array<{
    saleItemId: string;
    quantity: string;
    purchaseItemId: string | null;
    freeStock: string;
    purchases: Array<{
      purchaseItemId: string;
      purchaseId: string;
      purchaseStatus: string;
      supplierName: string | null;
      createdAt: string;
      open: string;
    }>;
  }>;
};

// Fase 3, PR-G: liga o item por encomenda à compra que vai trazê-lo, ou
// reserva do estoque se já houver unidade livre. O recebimento da compra
// ligada reserva a mercadoria para o pedido.
function BackorderPanel({
  orderId,
  onChanged,
}: {
  orderId: string;
  onChanged: () => void;
}) {
  const [options, setOptions] = useState<BackorderOptions>();
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    void fetch(`/api/orders/${orderId}/backorders`)
      .then((response) => response.json() as Promise<BackorderOptions>)
      .then((result) => {
        if (active) setOptions(result);
      });
    return () => {
      active = false;
    };
  }, [orderId]);

  async function post(path: string, body?: object) {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(`/api/orders/${orderId}/items/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(body ?? {}),
      });
      const result = (await response.json()) as { message?: string };
      if (!response.ok)
        throw new Error(result.message ?? 'Não foi possível salvar.');
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível salvar.',
      );
    } finally {
      setPending(false);
    }
  }

  if (!options) return null;
  return (
    <section className="sale-detail-card">
      <h3>Encomenda</h3>
      <p className="table-detail">
        Ligue o item à compra que vai trazê-lo: no recebimento, a mercadoria já
        fica reservada para este pedido.
      </p>
      {options.items.map((item) => {
        const usable = item.purchases.filter(
          (purchase) => Number(purchase.open) >= Number(item.quantity),
        );
        const selected =
          choice[item.saleItemId] ??
          item.purchaseItemId ??
          usable[0]?.purchaseItemId ??
          '';
        return (
          <div key={item.saleItemId} className="order-backorder-row">
            <div className="field">
              <label htmlFor={`backorder-${item.saleItemId}`}>
                Compra para {Number(item.quantity)} un.
              </label>
              {usable.length === 0 ? (
                <p className="table-detail">
                  Nenhuma compra aberta deste produto com unidades livres.
                  Registre a compra em Compras.
                </p>
              ) : (
                <select
                  id={`backorder-${item.saleItemId}`}
                  value={selected}
                  onChange={(event) =>
                    setChoice((current) => ({
                      ...current,
                      [item.saleItemId]: event.target.value,
                    }))
                  }
                >
                  {usable.map((purchase) => (
                    <option
                      key={purchase.purchaseItemId}
                      value={purchase.purchaseItemId}
                    >
                      {purchase.supplierName ?? 'Sem fornecedor'} ·{' '}
                      {purchaseStatus[purchase.purchaseStatus] ??
                        purchase.purchaseStatus}{' '}
                      · {Number(purchase.open)} livres
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="dialog-actions">
              {usable.length > 0 && (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={pending || !selected}
                  onClick={() =>
                    post(`${item.saleItemId}/link`, {
                      purchaseItemId: selected,
                    })
                  }
                >
                  {item.purchaseItemId ? 'Trocar compra' : 'Ligar à compra'}
                </button>
              )}
              {Number(item.freeStock) >= Number(item.quantity) && (
                <button
                  type="button"
                  className="button button-primary"
                  disabled={pending}
                  onClick={() => post(`${item.saleItemId}/reserve`)}
                >
                  Reservar do estoque ({Number(item.freeStock)} livres)
                </button>
              )}
            </div>
          </div>
        );
      })}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function OrderActions({
  order,
  canManage,
  canSettle,
  methods,
}: {
  order: OrderListItem;
  canManage: boolean;
  canSettle: boolean;
  methods: Method[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<OrderDetail>();
  const [mode, setMode] = useState<Mode>('view');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function load() {
    setError(undefined);
    const response = await fetch(`/api/orders/${order.id}`);
    const result = (await response.json()) as OrderDetail & {
      message?: string;
    };
    if (!response.ok)
      return setError(result.message ?? 'Não foi possível abrir o pedido.');
    setDetail(result);
  }

  function openChange(next: boolean) {
    setOpen(next);
    setMode('view');
    if (next) void load();
  }

  async function send(path: string, body: object) {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(`/api/orders/${order.id}/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as OrderDetail & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(result.message ?? 'Não foi possível salvar.');
      setDetail(result);
      setMode('view');
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível salvar.',
      );
    } finally {
      setPending(false);
    }
  }

  function run(action: OrderAction) {
    if (action.kind === 'status')
      return void send('status', { status: action.status });
    setError(undefined);
    setMode(action.kind);
  }

  const actions =
    canManage && detail
      ? orderActions(detail.status, {
          hasOnOrderItems: detail.sale.items.some(
            (item) => item.fulfillment === 'on_order',
          ),
        })
      : [];

  return (
    <>
      <button
        className="button button-secondary compact-button"
        type="button"
        onClick={() => openChange(true)}
      >
        <AppIcon name="eye" /> Detalhes
      </button>
      <Dialog open={open} onOpenChange={openChange}>
        <DialogContent className="sale-detail-dialog">
          <header className="sale-detail-header">
            <div className="sale-detail-title">
              <span className="sale-detail-icon">
                <AppIcon name="orders" />
              </span>
              <div>
                <span className="sale-detail-eyebrow">Pedido do site</span>
                <DialogTitle>Pedido #{order.number}</DialogTitle>
                <DialogDescription>
                  Feito em {dateTime(order.createdAt)} · referência{' '}
                  {order.externalReference}
                </DialogDescription>
              </div>
            </div>
            <div className="sale-detail-header-actions">
              <span
                className={`status-badge ${detail?.status ?? order.status}`}
              >
                {ORDER_STATUS_LABELS[detail?.status ?? order.status]}
              </span>
              <DialogClose className="dialog-close" aria-label="Fechar">
                ×
              </DialogClose>
            </div>
          </header>

          <div className="order-detail-body">
            {!detail && !error && <p className="table-detail">Carregando…</p>}
            {detail && mode === 'view' && <OrderSummary detail={detail} />}
            {detail && mode === 'view' && (
              <GatewayPayments
                // Depois de cancelar ou pagar, os pagamentos mudam também.
                key={`${detail.status}-${detail.advance.movements.length}`}
                orderId={order.id}
                canManage={canManage}
                canSettle={canSettle}
                onChanged={() => router.refresh()}
              />
            )}
            {detail &&
              mode === 'view' &&
              canManage &&
              (detail.status === 'paid' || detail.status === 'preparing') &&
              detail.sale.items.some(
                (item) => item.fulfillment === 'on_order',
              ) && (
                <BackorderPanel
                  orderId={order.id}
                  onChanged={() => {
                    void load();
                    router.refresh();
                  }}
                />
              )}
            {detail && mode === 'payment' && (
              <PaymentForm
                total={detail.sale.total}
                methods={methods}
                pending={pending}
                onBack={() => setMode('view')}
                onSubmit={(body) => send('payments', body)}
              />
            )}
            {detail && mode === 'cancel' && (
              <CancelForm
                paid={
                  Number(detail.advance.balance) > 0 ||
                  detail.status === 'shipped'
                }
                pending={pending}
                onBack={() => setMode('view')}
                onSubmit={(body) => send('cancel', body)}
              />
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {mode === 'view' && actions.length > 0 && (
              <div className="dialog-actions">
                {actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    className={
                      action.kind === 'cancel'
                        ? 'button button-danger'
                        : 'button button-primary'
                    }
                    disabled={pending}
                    onClick={() => run(action)}
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function OrderSummary({ detail }: { detail: OrderDetail }) {
  return (
    <>
      <section className="sale-detail-card sale-detail-overview">
        <div>
          <span>Cliente</span>
          <strong>{detail.customerName}</strong>
          <small>
            {detail.customerWhatsapp} · {detail.customerEmail}
          </small>
        </div>
        <div>
          <span>Entrega</span>
          <strong>
            {detail.shippingStreet}, {detail.shippingNumber}
            {detail.shippingComplement ? ` · ${detail.shippingComplement}` : ''}
          </strong>
          <small>
            {detail.shippingDistrict} · {detail.shippingCity}/
            {detail.shippingState} · {formatCep(detail.shippingCep)}
          </small>
        </div>
        <div>
          <span>Total</span>
          <strong>{money(detail.sale.total)}</strong>
          {Number(detail.advance.balance) > 0 && (
            <small>Pago a entregar: {money(detail.advance.balance)}</small>
          )}
          {detail.backorderDueAt && (
            <small
              className={
                new Date(detail.backorderDueAt) < new Date()
                  ? 'order-overdue'
                  : undefined
              }
            >
              Prazo da encomenda: {dateTime(detail.backorderDueAt)}
              {new Date(detail.backorderDueAt) < new Date()
                ? ' · atrasada'
                : ''}
            </small>
          )}
        </div>
      </section>

      {detail.isGift && (
        <section className="sale-detail-card sale-detail-section">
          <h3>Presente</h3>
          <p className="table-detail">
            Embale sem mostrar o preço
            {detail.giftMessage
              ? ' e escreva no cartão:'
              : '. O cliente não deixou mensagem para o cartão.'}
          </p>
          {detail.giftMessage && (
            <p className="order-gift-message">{detail.giftMessage}</p>
          )}
        </section>
      )}

      <section className="sale-detail-card sale-detail-section">
        <h3>Itens</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Produto</th>
                <th className="number">Qtd.</th>
                <th className="number">Preço</th>
              </tr>
            </thead>
            <tbody>
              {detail.sale.items.map((item) => (
                <tr key={item.id}>
                  <td data-label="Produto">
                    <strong>{item.name}</strong>
                    <span className="table-detail">
                      {item.variant}
                      {item.fulfillment === 'on_order'
                        ? item.purchase
                          ? ` · por encomenda, compra ${purchaseStatus[item.purchase.status] ?? item.purchase.status}${item.purchase.supplierName ? ` (${item.purchase.supplierName})` : ''}`
                          : ' · por encomenda, sem compra ligada'
                        : ''}
                    </span>
                  </td>
                  <td className="number" data-label="Quantidade">
                    {Number(item.quantity)}
                  </td>
                  <td className="number" data-label="Preço">
                    {money(item.unitPrice)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {detail.advance.movements.length > 0 && (
        <section className="sale-detail-card sale-detail-section">
          <h3>Pagamentos e reembolsos</h3>
          <ul className="order-timeline">
            {detail.advance.movements.map((movement) => (
              <li key={movement.id}>
                <strong>
                  {movementLabels[movement.type]}: {money(movement.amount)}
                </strong>
                <span className="table-detail">
                  {dateTime(movement.occurredAt)}
                  {Number(movement.feeAmount) > 0
                    ? ` · tarifa ${money(movement.feeAmount)}`
                    : ''}
                  {movement.reference ? ` · ${movement.reference}` : ''}
                  {movement.reason ? ` · ${movement.reason}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="sale-detail-card sale-detail-section">
        <h3>Histórico</h3>
        <ul className="order-timeline">
          {detail.history.map((item) => (
            <li key={`${item.toStatus}-${item.createdAt}`}>
              <strong>{ORDER_STATUS_LABELS[item.toStatus]}</strong>
              <span className="table-detail">
                {dateTime(item.createdAt)} · {actorLabel(item)}
                {item.reason ? ` · ${item.reason}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function PaymentForm({
  total,
  methods,
  pending,
  onBack,
  onSubmit,
}: {
  total: string;
  methods: Method[];
  pending: boolean;
  onBack: () => void;
  onSubmit: (body: object) => void;
}) {
  const [methodId, setMethodId] = useState(methods[0]?.id ?? '');
  const [fee, setFee] = useState('');
  const [reference, setReference] = useState('');

  if (methods.length === 0)
    return (
      <div className="sale-detail-card">
        <p>
          Nenhuma forma de pagamento ativa está ligada a uma conta. Vincule uma
          conta à forma de pagamento em Configurações.
        </p>
        <div className="dialog-actions">
          <button
            className="button button-secondary"
            type="button"
            onClick={onBack}
          >
            Voltar
          </button>
        </div>
      </div>
    );

  return (
    <form
      className="sale-detail-card"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          paymentMethodId: methodId,
          amount: Number(total).toFixed(2),
          ...(fee ? { feeAmount: fee } : {}),
          ...(reference.trim() ? { reference: reference.trim() } : {}),
        });
      }}
    >
      <h3>Registrar pagamento recebido</h3>
      <p className="table-detail">
        Valor do pedido: <strong>{money(total)}</strong>. O dinheiro entra no
        caixa como pago a entregar; a receita só conta no envio.
      </p>
      <div className="field">
        <label htmlFor="order-payment-method">Forma de pagamento</label>
        <select
          id="order-payment-method"
          value={methodId}
          onChange={(event) => setMethodId(event.target.value)}
          required
        >
          {methods.map((method) => (
            <option key={method.id} value={method.id}>
              {method.name}
            </option>
          ))}
        </select>
      </div>
      <CurrencyInput
        label="Tarifa cobrada"
        value={fee}
        onValueChange={setFee}
        hint="Deixe em branco para usar a tarifa da forma de pagamento."
      />
      <div className="field">
        <label htmlFor="order-payment-reference">Comprovante</label>
        <input
          id="order-payment-reference"
          value={reference}
          maxLength={120}
          placeholder="ID do Pix, por exemplo"
          onChange={(event) => setReference(event.target.value)}
        />
      </div>
      <div className="dialog-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={onBack}
        >
          Voltar
        </button>
        <button
          className="button button-primary"
          disabled={pending || !methodId}
        >
          {pending ? 'Registrando…' : 'Confirmar pagamento'}
        </button>
      </div>
    </form>
  );
}

function CancelForm({
  paid,
  pending,
  onBack,
  onSubmit,
}: {
  paid: boolean;
  pending: boolean;
  onBack: () => void;
  onSubmit: (body: object) => void;
}) {
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  return (
    <form
      className="sale-detail-card"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          reason: reason.trim(),
          ...(reference.trim() ? { reference: reference.trim() } : {}),
        });
      }}
    >
      <h3>Cancelar pedido</h3>
      <p className="table-detail">
        {paid
          ? 'O estoque volta e o valor pago é registrado como reembolso ao cliente. Faça a devolução do dinheiro no banco ou no provedor.'
          : 'A reserva é liberada. O pedido continua no histórico.'}
      </p>
      <div className="field">
        <label htmlFor="order-cancel-reason">Motivo</label>
        <textarea
          id="order-cancel-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          required
          minLength={3}
          maxLength={300}
        />
      </div>
      {paid && (
        <div className="field">
          <label htmlFor="order-cancel-reference">
            Comprovante do reembolso
          </label>
          <input
            id="order-cancel-reference"
            value={reference}
            maxLength={120}
            onChange={(event) => setReference(event.target.value)}
          />
        </div>
      )}
      <div className="dialog-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={onBack}
        >
          Voltar
        </button>
        <button
          className="button button-danger"
          disabled={pending || reason.trim().length < 3}
        >
          {pending ? 'Cancelando…' : 'Confirmar cancelamento'}
        </button>
      </div>
    </form>
  );
}
