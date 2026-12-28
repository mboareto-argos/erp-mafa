import type { Metadata } from 'next';
import Link from 'next/link';
import { after, connection } from 'next/server';
import { OrderActions, Refresher } from '@/components/order-actions';
import { Icon } from '@/components/icon';
import { Empty, Head } from '@/components/ui';
import { brl, businessDays } from '@/lib/catalog/model';
import { STEPS, statusInfo } from '@/lib/order';
import { logFailure } from '@/lib/server/log';
import { hasAccess, linkOpen, trackingUrl } from '@/lib/server/order-access';
import {
  isUnpaid,
  notifyCustomer,
  orderItems,
  syncOrder,
} from '@/lib/server/orders';
import { orderDeps } from '@/lib/server/shop';
import { whatsappLink } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Seu pedido',
  robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Tempo em que a página espera a confirmação depois da volta. */
const CONFIRMING = 30 * 60 * 1000;

const day = (date: Date) =>
  date.toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'America/Sao_Paulo',
  });
const time = (date: Date) =>
  date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });

// O endereço sozinho não abre nada: vale o cookie dado na compra ou no link
// (ADR-0025). A página nunca mostra nome, contato, endereço nem CPF.
async function load(id: string) {
  await connection();
  if (!UUID.test(id)) return null;
  const deps = orderDeps();
  const found = await deps.db.order.findUnique({ where: { id } });
  if (!found || !linkOpen(found) || !(await hasAccess(found))) return null;
  if (!found.number) return { order: found, erp: null, stale: false };
  try {
    const { order, erpOrder } = await syncOrder(deps, id, found.number);
    // Se o e-mail deste estado falhou antes, esta é outra chance.
    after(() =>
      notifyCustomer(deps, order).catch((error) =>
        logFailure('email_do_pedido', error),
      ),
    );
    return { order, erp: erpOrder, stale: false };
  } catch (error) {
    logFailure('pedido_desatualizado', error);
    return { order: found, erp: null, stale: true };
  }
}

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const loaded = await load((await params).id);
  if (!loaded)
    return (
      <div className="wrap page">
        <Empty
          title="Abra o pedido pelo seu link"
          actions={
            <Link href="/ajuda" className="btn line">
              Ver a ajuda
            </Link>
          }
        >
          Este pedido não está aberto neste navegador. Use o link de
          acompanhamento que você recebeu ou copiou.
        </Empty>
      </div>
    );
  const { order, erp, stale } = loaded;
  const { paidAt, shippedAt, deliveredAt, cancelledAt, expiresAt } = order;
  const unpaid = isUnpaid(order.status);
  // eslint-disable-next-line react-hooks/purity -- página montada por visita
  const now = Date.now();
  const confirming =
    unpaid &&
    !!order.returnedAt &&
    now - order.returnedAt.getTime() < CONFIRMING;
  const info = statusInfo(order.status, {
    paid: !!paidAt,
    review: order.underReview,
    confirming,
  });
  const dates = [paidAt, paidAt, shippedAt, deliveredAt];
  const help = whatsappLink(
    `Olá! Preciso de ajuda com o pedido ${order.number ?? ''} do site da MAFA Store.`,
  );
  return (
    <div className="wrap page ord">
      <Refresher
        waiting={(confirming && !order.underReview) || !order.number}
      />
      <Head
        title={order.number ? `Pedido ${order.number}` : 'Seu pedido'}
        lede={`Feito em ${day(order.createdAt)}`}
      />
      <div className="crt">
        <div>
          <section
            className={info.problem ? 'stt ex' : 'stt'}
            aria-live="polite"
          >
            <h2>{info.title}</h2>
            <p>{info.text}</p>
            {unpaid && expiresAt && !order.underReview && (
              <p>
                Pedido reservado até as <b>{time(expiresAt)}</b>.
              </p>
            )}
            {stale && (
              <p className="sm">
                Não deu para consultar a loja agora. Este é o último estado que
                recebemos.
              </p>
            )}
          </section>
          <OrderActions
            id={order.id}
            canPay={unpaid && !order.underReview}
            paidMaybe={confirming}
            link={trackingUrl(order, orderDeps().site)}
          >
            {order.status !== 'cancelled' && (
              <ol className="trk" aria-label="Andamento">
                {STEPS.map((label, i) => (
                  <li
                    key={label}
                    className={i < info.step ? 'ok' : ''}
                    aria-current={i === info.step ? 'step' : undefined}
                  >
                    <b>{label}</b>
                    {i < info.step && dates[i] && <em>{day(dates[i])}</em>}
                  </li>
                ))}
              </ol>
            )}
          </OrderActions>
        </div>
        <aside>
          <h2>Resumo</h2>
          <ul className="ord-i">
            {orderItems(order).map((item) => (
              <li key={item.variantId}>
                <span>
                  <b>{item.name}</b>
                  <span className="sm">
                    {[item.detail, `Quantidade: ${item.quantity}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <strong>{brl(Number(item.unitPrice) * item.quantity)}</strong>
              </li>
            ))}
          </ul>
          <dl className="sum">
            <div className="tot">
              <dt>Total</dt>
              <dd>{brl(order.total.toString())}</dd>
            </div>
          </dl>
          {erp && !cancelledAt && !deliveredAt && (
            <p className="ck-dl">
              <Icon name="pin" size={18} />
              <span>
                <b>Entrega em {erp.delivery.city}</b>
                {businessDays(erp.delivery)} depois da confirmação do pagamento
              </span>
            </p>
          )}
          {erp?.gift && (
            <p className="sm">Presente: caixa sem preço, com cartão.</p>
          )}
          {help && (
            <a
              href={help}
              className="btn line"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="chat" size={18} />
              Falar com o atendimento
            </a>
          )}
        </aside>
      </div>
    </div>
  );
}
