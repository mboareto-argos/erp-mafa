'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import {
  cancelMyOrder,
  payOrder,
  renewLink,
  type OrderActionResult,
} from '@/app/shop-actions';

const EVERY = 5000;
const TIMES = 36;

/** Atualiza a página: sozinha enquanto espera, e ao voltar para a aba. */
export function Refresher({ waiting }: { waiting: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [router]);
  useEffect(() => {
    if (!waiting) return;
    let times = 0;
    const timer = setInterval(() => {
      if (++times > TIMES) return clearInterval(timer);
      if (document.visibilityState === 'visible') router.refresh();
    }, EVERY);
    return () => clearInterval(timer);
  }, [router, waiting]);
  return null;
}

export function OrderActions({
  id,
  canPay,
  paidMaybe,
  link,
  children,
}: {
  id: string;
  canPay: boolean;
  /** Acabou de voltar do pagamento: pagar de novo não é a ação principal. */
  paidMaybe: boolean;
  link: string;
  children: ReactNode;
}) {
  const router = useRouter();
  // O aviso aparece junto do botão que o causou.
  const [message, setMessage] = useState<{
    at: 'pedido' | 'link';
    text: string;
  } | null>(null);
  const [asking, setAsking] = useState<'cancelar' | 'trocar' | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (
    at: 'pedido' | 'link',
    action: (id: string) => Promise<OrderActionResult>,
    done?: string,
  ) =>
    startTransition(async () => {
      setMessage(null);
      const result = await action(id).catch((): OrderActionResult => ({
        ok: false,
        message: 'Sem conexão. Tente de novo em instantes.',
      }));
      setAsking(null);
      if (result.ok && result.url) return window.location.assign(result.url);
      const text = result.ok ? done : result.message;
      setMessage(text ? { at, text } : null);
      router.refresh();
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setMessage({ at: 'link', text: 'Link copiado.' });
    } catch {
      setMessage({
        at: 'link',
        text: 'Não deu para copiar. Selecione o link acima.',
      });
    }
  };

  return (
    <>
      {canPay && (
        <div className="row-b">
          <button
            type="button"
            className={paidMaybe ? 'btn line' : 'btn gold'}
            disabled={pending}
            onClick={() => run('pedido', payOrder)}
          >
            {paidMaybe ? 'Ainda não paguei' : 'Pagar agora'}
          </button>
          {asking !== 'cancelar' ? (
            <button
              type="button"
              className="lk"
              disabled={pending}
              onClick={() => setAsking('cancelar')}
            >
              Cancelar pedido
            </button>
          ) : (
            <Confirm
              text="Cancelar o pedido? Os itens voltam para a loja."
              yes="Sim, cancelar"
              pending={pending}
              onYes={() => run('pedido', cancelMyOrder)}
              onNo={() => setAsking(null)}
            />
          )}
        </div>
      )}
      <p className="act-m" role="status">
        {message?.at === 'pedido' && message.text}
      </p>
      {children}
      <section className="ord-l">
        <h2>Link de acompanhamento</h2>
        <p className="sm">
          Guarde este link para ver o pedido em qualquer aparelho. Quem tiver o
          link vê os itens e o andamento, nunca os seus dados.
        </p>
        <input
          readOnly
          value={link}
          aria-label="Link de acompanhamento"
          onFocus={(event) => event.target.select()}
        />
        <div className="row-b">
          <button type="button" className="btn line" onClick={copy}>
            Copiar link
          </button>
          {asking !== 'trocar' ? (
            <button
              type="button"
              className="lk"
              disabled={pending}
              onClick={() => setAsking('trocar')}
            >
              Trocar o link
            </button>
          ) : (
            <Confirm
              text="Trocar o link? O atual deixa de abrir, inclusive o dos e-mails."
              yes="Sim, trocar"
              pending={pending}
              onYes={() =>
                run('link', renewLink, 'Link trocado. Copie o novo.')
              }
              onNo={() => setAsking(null)}
            />
          )}
        </div>
        <p className="act-m" role="status">
          {message?.at === 'link' && message.text}
        </p>
      </section>
    </>
  );
}

function Confirm({
  text,
  yes,
  pending,
  onYes,
  onNo,
}: {
  text: string;
  yes: string;
  pending: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div className="row-b" role="group" aria-label={text}>
      <span>{text}</span>
      <button
        type="button"
        className="btn solid"
        disabled={pending}
        onClick={onYes}
        autoFocus
      >
        {yes}
      </button>
      <button type="button" className="lk" disabled={pending} onClick={onNo}>
        Não
      </button>
    </div>
  );
}
