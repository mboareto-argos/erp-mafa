'use client';

import Link from 'next/link';
import { cartDelivery, cartTotals } from '@/lib/cart';
import { brl, businessDays } from '@/lib/catalog/model';
import { useCartQuote } from './cart-store';
import { CartLines, Notices, Summary } from './cart-view';
import { CepForm } from './cep-form';
import { Icon } from './icon';
import { Empty } from './ui';

export function CartPage() {
  const quote = useCartQuote();
  const { lines, notices } = quote;
  if (quote.empty)
    return (
      <>
        <Notices notices={notices} />
        <EmptyBag />
      </>
    );
  if (quote.loading)
    return <p role="status">Conferindo preço e disponibilidade…</p>;
  if (!lines.length)
    return (
      <Empty
        title="Não deu para abrir a sacola agora"
        actions={
          <button type="button" className="btn solid" onClick={quote.refresh}>
            Tentar de novo
          </button>
        }
      >
        Os seus itens continuam guardados. Tente de novo em instantes.
      </Empty>
    );
  const totals = cartTotals(lines);
  const delivery = cartDelivery(lines);
  const blocked =
    quote.failed ||
    lines.some((line) => line.variant.availability === 'unavailable');
  const action = (label: string) =>
    blocked ? (
      <button type="button" className="btn gold" disabled>
        {label}
      </button>
    ) : (
      <Link href="/checkout" className="btn gold">
        {label}
      </Link>
    );
  return (
    <>
      <Notices notices={notices} />
      <div className="crt">
        <CartLines lines={lines} />
        <aside>
          <h2>Resumo</h2>
          <Summary totals={totals} />
          {delivery && (
            <p className="sm">
              Prazo de {businessDays(delivery)} depois da confirmação do
              pagamento.
            </p>
          )}
          {blocked && !quote.failed && (
            <p className="bad" role="status">
              Há um item indisponível na sacola.
            </p>
          )}
          {quote.failed && (
            <p className="bad" role="alert">
              Não deu para conferir os preços agora.{' '}
              <button type="button" className="lk" onClick={quote.refresh}>
                Tentar de novo
              </button>
            </p>
          )}
          {action('Ir para o checkout')}
          <Link href="/catalogo" className="btn line">
            Continuar comprando
          </Link>
          <ul className="trust">
            <li>
              <Icon name="check" size={16} />
              Sem cadastro obrigatório
            </li>
            <li>
              <Icon name="check" size={16} />
              Pix ou cartão, na página da InfinitePay
            </li>
          </ul>
          <CepForm />
        </aside>
      </div>
      <div className="cart-bar">
        <span>
          <em>Total</em>
          <b>{brl(totals.total)}</b>
        </span>
        {action('Finalizar')}
      </div>
    </>
  );
}

export const EmptyBag = () => (
  <Empty
    title="A sua sacola está vazia"
    actions={
      <Link href="/catalogo" className="btn solid">
        Ver fragrâncias
      </Link>
    }
  >
    Boas escolhas levam tempo. Que tal começar pelo catálogo?
  </Empty>
);
