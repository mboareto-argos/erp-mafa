'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cartTotals } from '@/lib/cart';
import { setPanel, useCart, useCartQuote, usePanel } from './cart-store';
import { CartLines, Notices, Summary } from './cart-view';
import { Icon } from './icon';
import { Modal } from './modal';

const close = () => setPanel(false);

export function BagButton() {
  const count = useCart().reduce((n, entry) => n + entry.quantity, 0);
  const pathname = usePathname();
  const label = `Sacola, ${count} ${count === 1 ? 'item' : 'itens'}`;
  const content = (
    <>
      <Icon name="bag" size={21} />
      {count > 0 && <span className="bdg">{count}</span>}
    </>
  );
  // Na sacola e no checkout, a janela repetiria a página.
  return pathname === '/sacola' || pathname === '/checkout' ? (
    <Link href="/sacola" className="ib bag" aria-label={label}>
      {content}
    </Link>
  ) : (
    <button
      type="button"
      className="ib bag"
      aria-label={label}
      onClick={() => setPanel(true)}
    >
      {content}
    </button>
  );
}

export function BagPanel() {
  const open = usePanel();
  return (
    <Modal open={open} onClose={close} title="Sacola" className="side right">
      <BagContent />
    </Modal>
  );
}

function BagContent() {
  const { empty, lines, loading, failed, notices } = useCartQuote();
  if (empty)
    return (
      <div className="mc-e">
        <Notices notices={notices} />
        <p>A sua sacola está vazia.</p>
        <Link href="/catalogo" className="btn line" onClick={close}>
          Ver fragrâncias
        </Link>
      </div>
    );
  return (
    <>
      <Notices notices={notices} />
      {loading && <p role="status">Conferindo preço e disponibilidade…</p>}
      {failed && (
        <p role="alert" className="bad">
          Não deu para conferir os preços agora. Tente de novo em instantes.
        </p>
      )}
      <CartLines lines={lines} />
      {lines.length > 0 && (
        <div className="mc-f">
          <Summary totals={cartTotals(lines)} />
          <Link href="/checkout" className="btn gold" onClick={close}>
            Finalizar compra
          </Link>
          <Link href="/sacola" className="btn line" onClick={close}>
            Ver sacola
          </Link>
        </div>
      )}
    </>
  );
}
