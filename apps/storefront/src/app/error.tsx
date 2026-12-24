'use client';

import Link from 'next/link';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="wrap page">
      <div className="empty" role="alert">
        <h1>Esta página não abriu agora</h1>
        <p>É um problema nosso, não seu. Espere um minuto e tente de novo.</p>
        <div className="row-b">
          <button type="button" className="btn solid" onClick={reset}>
            Tentar de novo
          </button>
          <Link href="/" className="btn line">
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}
