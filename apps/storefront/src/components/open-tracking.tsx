'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { openTracking } from '@/app/shop-actions';
import { Empty } from './ui';

// O token vem depois do `#`, que o navegador não manda ao servidor. Daqui ele
// vai no corpo do pedido e sai do endereço e do histórico.
export function OpenTracking() {
  const [state, setState] = useState<'abrindo' | 'invalido' | 'falhou'>(
    'abrindo',
  );
  useEffect(() => {
    let active = true;
    const open = async () => {
      const token = window.location.hash.slice(1);
      const result = await openTracking(token).catch(
        () => ({ error: 'falhou' }) as const,
      );
      if (!active) return;
      if ('orderId' in result)
        window.location.replace(`/pedido/${result.orderId}`);
      else setState(result.error);
    };
    void open();
    window.addEventListener('hashchange', open);
    return () => {
      active = false;
      window.removeEventListener('hashchange', open);
    };
  }, []);
  if (state === 'abrindo') return <p role="status">Abrindo o seu pedido…</p>;
  return state === 'falhou' ? (
    <Empty
      title="Não deu para abrir agora"
      actions={
        <button
          type="button"
          className="btn solid"
          onClick={() => window.location.reload()}
        >
          Tentar de novo
        </button>
      }
    >
      O seu pedido continua registrado. Tente de novo em instantes.
    </Empty>
  ) : (
    <Empty
      title="Este link não abre um pedido"
      actions={
        <Link href="/ajuda" className="btn line">
          Ver a ajuda
        </Link>
      }
    >
      Confira se o link foi copiado por inteiro. Ele também deixa de valer
      quando é trocado ou 90 dias depois da entrega.
    </Empty>
  );
}
