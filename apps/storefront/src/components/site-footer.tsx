import Link from 'next/link';
import { SITE_NAME, SITE_SLOGAN } from '@/lib/site';
import { NAV } from './nav';

export function SiteFooter({ helpLink }: { helpLink: string | null }) {
  return (
    <footer className="ftr">
      <div className="khatam" />
      <div className="wrap ftr-g">
        <div>
          <p className="logo">
            <b>MAFA</b> Store
          </p>
          <p className="slog">{SITE_SLOGAN}</p>
          <p>
            Perfumes árabes e produtos selecionados de beleza e autocuidado, no
            ABC Paulista.
          </p>
        </div>
        <nav aria-label="Comprar">
          <h2>Comprar</h2>
          {NAV.slice(0, 2).map(({ href, label }) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Ajuda">
          <h2>Ajuda</h2>
          <Link href="/ajuda#entrega">Entrega e prazo</Link>
          <Link href="/ajuda#trocas">Trocas e devoluções</Link>
          <Link href="/ajuda#privacidade">Privacidade</Link>
          {helpLink && (
            <a href={helpLink} target="_blank" rel="noopener noreferrer">
              Falar com o atendimento
            </a>
          )}
        </nav>
      </div>
      <div className="wrap ftr-b">
        <p>As marcas citadas pertencem a seus titulares.</p>
        <p>© {SITE_NAME}</p>
      </div>
    </footer>
  );
}
