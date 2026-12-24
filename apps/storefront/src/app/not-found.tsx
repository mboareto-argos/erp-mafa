import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Página não encontrada' };

export default function NotFound() {
  return (
    <div className="wrap page">
      <div className="empty">
        <h1>Esta página não existe</h1>
        <p>
          O endereço pode ter mudado ou o produto pode ter saído da seleção.
        </p>
        <div className="row-b">
          <Link href="/catalogo" className="btn solid">
            Ver fragrâncias
          </Link>
          <Link href="/" className="btn line">
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}
