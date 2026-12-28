'use client';

import Form from 'next/form';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BagButton, BagPanel } from './bag-panel';
import { Icon } from './icon';
import { Modal } from './modal';
import { NAV } from './nav';

const EXAMPLES = [
  'Doce e feminino',
  'Masculino para trabalhar',
  'Body splash fresco',
  'Loção de baunilha',
  'Para encontros à noite',
];

export function SiteHeader({
  helpLink,
  shop,
}: {
  helpLink: string | null;
  shop: boolean;
}) {
  const pathname = usePathname();
  const [panel, setPanel] = useState<'menu' | 'busca' | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const close = () => setPanel(null);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 40);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  // Início e produto abrem com o palco escuro por baixo do cabeçalho.
  const overStage = pathname === '/' || pathname.startsWith('/produto/');
  return (
    <header
      className={[
        'hdr',
        overStage && !scrolled ? 'dark' : 'solid',
        overStage ? 'over-h' : '',
      ].join(' ')}
    >
      <div className="wrap">
        <div className="hl">
          <button
            type="button"
            className="ib mob"
            aria-label="Abrir menu"
            onClick={() => setPanel('menu')}
          >
            <Icon name="menu" />
          </button>
          <nav className="dsk" aria-label="Principal">
            {NAV.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? 'page' : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <Link href="/" className="logo" aria-label="MAFA Store, início">
          <b>MAFA</b> Store
        </Link>
        <div className="hr">
          <button
            type="button"
            className="ib"
            aria-label="Buscar"
            onClick={() => setPanel('busca')}
          >
            <Icon name="search" size={21} />
          </button>
          {helpLink && (
            <a
              className={shop ? 'ib dsk-i' : 'ib'}
              href={helpLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Falar com o atendimento no WhatsApp"
            >
              <Icon name="chat" size={21} />
            </a>
          )}
          {shop && <BagButton />}
        </div>
      </div>

      <Modal
        open={panel === 'menu'}
        onClose={close}
        title="Menu"
        className="side"
      >
        <nav className="mnu" aria-label="Menu">
          {NAV.map(({ href, label }) => (
            <Link key={href} href={href} className="big" onClick={close}>
              {label}
            </Link>
          ))}
        </nav>
      </Modal>

      <Modal
        open={panel === 'busca'}
        onClose={close}
        title="Busca"
        className="top"
      >
        <Form
          action="/catalogo"
          role="search"
          className="srch"
          onSubmit={close}
        >
          <label htmlFor="busca-topo">O que você procura?</label>
          <div className="nl">
            <Icon name="search" />
            <input
              id="busca-topo"
              name="q"
              type="search"
              maxLength={120}
              placeholder="Descreva do seu jeito"
              autoComplete="off"
              data-foco
            />
            <button type="submit" className="btn solid">
              Buscar
            </button>
          </div>
        </Form>
        <div className="ex">
          {EXAMPLES.map((text) => (
            <Link
              key={text}
              href={`/catalogo?q=${encodeURIComponent(text)}`}
              onClick={close}
            >
              {text}
            </Link>
          ))}
        </div>
      </Modal>
      {shop && <BagPanel />}
    </header>
  );
}
