'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icon';

// Janela sobre `<dialog>`: o navegador prende o foco, fecha com Esc e devolve
// o foco a quem abriu.
export function Modal({
  open,
  onClose,
  title,
  className,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  className: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // O autoFocus do React não vira atributo: sem isto, o foco iria para o
      // botão de fechar.
      dialog.querySelector<HTMLElement>('[data-foco]')?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`mod ${className}`}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        // Clique no fundo: o alvo é o próprio dialog.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="mod-in">
          <header>
            <h2>{title}</h2>
            <button
              type="button"
              className="ib"
              aria-label="Fechar"
              onClick={onClose}
            >
              <Icon name="x" />
            </button>
          </header>
          <div className="mod-b">{children}</div>
          {footer && <footer>{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
