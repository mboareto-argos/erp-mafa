import Link from 'next/link';
import { AppIcon } from '@/components/layout/app-icon';
import {
  ListingMetrics,
  ListingPagination,
} from '@/components/listings/listing-ui';
import {
  OrderActions,
  type OrderListItem,
} from '@/components/orders/order-actions';
import {
  ORDER_FILTERS,
  ORDER_STATUS_LABELS,
  paymentReviewText,
  type PaymentReviewItem,
  type OrderStatus,
} from '@/lib/online-orders';
import { backendAuthenticatedRequest, getSession } from '@/lib/session';

type OrdersPage = {
  items: OrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  counts: Partial<Record<OrderStatus, number>>;
};
type Method = {
  id: string;
  name: string;
  status: string;
  financialAccountId?: string | null;
};
const PAGE_SIZE = 20;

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

// Fase 3, PR-F: pedidos do site (ADR-0022, itens 6, 7 e 9). A equipe
// registra o pagamento recebido, prepara, envia e marca a entrega.
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const { status, page } = await searchParams;
  const filter = ORDER_FILTERS.some((item) => item.value === status)
    ? (status as OrderStatus | 'all')
    : 'all';
  const currentPage = Math.max(Number(page ?? '1') || 1, 1);
  const query = new URLSearchParams({
    page: String(currentPage),
    pageSize: String(PAGE_SIZE),
    ...(filter !== 'all' ? { status: filter } : {}),
  });
  const [result, methods, session, review] = await Promise.all([
    backendAuthenticatedRequest(`/orders?${query}`) as Promise<OrdersPage>,
    backendAuthenticatedRequest('/payments/methods') as Promise<Method[]>,
    getSession() as Promise<{ permissions: string[] } | null>,
    backendAuthenticatedRequest('/payment-gateway/review') as Promise<
      PaymentReviewItem[]
    >,
  ]);
  const canManage = session?.permissions.includes('manage_sales') ?? false;
  const count = (key: OrderStatus) => result.counts[key] ?? 0;

  return (
    <main className="page-content">
      <div className="page-heading">
        <div>
          <h1>Pedidos</h1>
          <p>
            Pedidos do site: registre o pagamento recebido, prepare, envie e
            confirme a entrega.
          </p>
        </div>
      </div>
      <ListingMetrics
        metrics={[
          {
            label: 'Aguardando pagamento',
            value: count('awaiting_payment') + count('payment_failed'),
            detail: 'A reserva expira se o pagamento não chegar',
            icon: 'finance',
          },
          {
            label: 'A preparar e enviar',
            value: count('paid') + count('preparing'),
            detail: 'Pagos, ainda na loja',
            icon: 'orders',
          },
          {
            label: 'A caminho',
            value: count('shipped'),
            detail: 'Enviados, sem entrega confirmada',
            icon: 'orders',
          },
        ]}
      />
      {review.length > 0 && (
        <section
          className="data-card order-review"
          aria-labelledby="payment-review"
        >
          <div className="data-card-heading">
            <div>
              <h2 id="payment-review">Pagamentos para conferir</h2>
              <p>Abra os detalhes do pedido para resolver.</p>
            </div>
          </div>
          <ul className="order-timeline order-review-list">
            {review.map((item) => (
              <li key={item.id}>
                <strong>
                  Pedido #{item.orderNumber}
                  {item.paidAmount ? ` · ${money(item.paidAmount)}` : ''}
                </strong>
                <span className="table-detail">
                  {paymentReviewText({ ...item, refundNotifiedAt: null })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <nav className="finance-tabs" aria-label="Filtrar pedidos por estado">
        {ORDER_FILTERS.map((item) => (
          <Link
            key={item.value}
            href={
              item.value === 'all'
                ? '/pedidos'
                : `/pedidos?status=${item.value}`
            }
            aria-current={filter === item.value ? 'page' : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <section className="data-card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Cliente</th>
                <th>Estado</th>
                <th className="number">Itens</th>
                <th className="number">Total</th>
                <th className="table-actions-column">Ações</th>
              </tr>
            </thead>
            <tbody>
              {result.items.length === 0 ? (
                <tr className="table-empty-row">
                  <td className="table-empty-cell" colSpan={6}>
                    <div className="table-empty-content">
                      <span>
                        <AppIcon name="orders" />
                      </span>
                      <strong>
                        {filter === 'all'
                          ? 'Nenhum pedido do site ainda'
                          : 'Nenhum pedido neste estado'}
                      </strong>
                      <p>
                        Os pedidos feitos no site aparecem aqui, já com o
                        estoque reservado.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                result.items.map((order) => (
                  <tr key={order.id}>
                    <td data-label="Pedido">
                      <strong>Pedido #{order.number}</strong>
                      <span className="table-detail">
                        {dateTime(order.createdAt)}
                      </span>
                    </td>
                    <td data-label="Cliente">
                      <strong>{order.customerName}</strong>
                      <span className="table-detail">{order.shippingCity}</span>
                    </td>
                    <td data-label="Estado">
                      <span className={`status-badge ${order.status}`}>
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                      {order.backorderOverdue ? (
                        <span className="table-detail order-overdue">
                          Encomenda atrasada
                        </span>
                      ) : (
                        order.hasOnOrderItems &&
                        order.status !== 'cancelled' && (
                          <span className="table-detail">Tem encomenda</span>
                        )
                      )}
                      {order.status === 'awaiting_payment' &&
                        order.expiresAt && (
                          <span className="table-detail">
                            Reserva até {dateTime(order.expiresAt)}
                          </span>
                        )}
                    </td>
                    <td className="number" data-label="Itens">
                      {order.itemCount}
                      {order.isGift && (
                        <span className="table-detail">Presente</span>
                      )}
                    </td>
                    <td className="number" data-label="Total">
                      {money(order.total)}
                    </td>
                    <td className="table-actions-cell" data-label="Ações">
                      <OrderActions
                        order={order}
                        canManage={canManage}
                        canSettle={
                          session?.permissions.includes(
                            'manage_financial_accounts',
                          ) ?? false
                        }
                        methods={methods.filter(
                          (method) =>
                            method.status === 'active' &&
                            Boolean(method.financialAccountId),
                        )}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      <ListingPagination
        page={result.page}
        total={result.total}
        pageSize={result.pageSize}
        extraParams={{ status: filter === 'all' ? undefined : filter }}
      />
    </main>
  );
}
