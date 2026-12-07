import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { OlfactoryEditor } from '@/components/catalog/olfactory-editor';
import type { OlfactoryProfile, OlfactoryTerm } from '@/lib/olfactory';
import {
  ApiRequestError,
  backendAuthenticatedRequest,
  getSession,
} from '@/lib/session';

// Fase 2, PR-D: edição da ficha olfativa do produto (manage_catalog).
export default async function OlfactoryProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = (await getSession()) as { permissions: string[] } | null;
  if (!session?.permissions.includes('manage_catalog')) redirect('/inicio');
  const { id } = await params;

  const [product, result, terms] = await Promise.all([
    (
      backendAuthenticatedRequest(`/catalog/products/${id}`) as Promise<{
        id: string;
        name: string;
      }>
    ).catch((error: unknown) => {
      if (
        error instanceof ApiRequestError &&
        (error.status === 404 || error.status === 400)
      )
        notFound();
      throw error;
    }),
    backendAuthenticatedRequest(
      `/catalog/products/${id}/olfactory-profile`,
    ) as Promise<{ profile: OlfactoryProfile | null }>,
    backendAuthenticatedRequest('/catalog/olfactory-terms') as Promise<
      OlfactoryTerm[]
    >,
  ]);

  return (
    <main className="page-content grid max-w-4xl gap-5">
      <Link
        href={`/produtos/${product.id}`}
        className="inline-flex items-center gap-1 text-sm font-semibold text-neutral-500 hover:text-neutral-900"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        {product.name}
      </Link>
      <div className="page-heading">
        <div>
          <h1>Ficha olfativa</h1>
          <p>
            {product.name}. Salvar devolve a ficha para revisão; só a ficha
            aprovada pelo proprietário aparece no site.
          </p>
        </div>
      </div>
      <OlfactoryEditor
        productId={product.id}
        productName={product.name}
        profile={result.profile}
        terms={terms}
      />
    </main>
  );
}
