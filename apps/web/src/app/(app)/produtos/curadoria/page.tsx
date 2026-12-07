import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { CurationLists } from '@/components/catalog/curation-lists';
import type { OlfactoryTerm } from '@/lib/olfactory';
import { backendAuthenticatedRequest, getSession } from '@/lib/session';

// Fase 2, PR-D (ADR-0019, item 4): listas da curadoria (manage_catalog).
export default async function CurationPage() {
  const session = (await getSession()) as { permissions: string[] } | null;
  if (!session?.permissions.includes('manage_catalog')) redirect('/inicio');
  const terms = (await backendAuthenticatedRequest(
    '/catalog/olfactory-terms',
  )) as OlfactoryTerm[];

  return (
    <main className="page-content grid max-w-4xl gap-5">
      <Link
        href="/produtos"
        className="inline-flex items-center gap-1 text-sm font-semibold text-neutral-500 hover:text-neutral-900"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Produtos
      </Link>
      <div className="page-heading">
        <div>
          <h1>Listas da curadoria</h1>
          <p>
            Famílias, sensações, contextos, eixos do DNA, acordes e notas usados
            nas fichas olfativas. Um termo desativado some das fichas novas, mas
            continua nas que já o usam.
          </p>
        </div>
      </div>
      <CurationLists terms={terms} />
    </main>
  );
}
