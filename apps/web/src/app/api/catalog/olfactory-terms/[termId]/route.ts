import { forward, isUuid, notFound } from '@/lib/api-proxy';

// Fase 2, PR-D: renomear, reordenar ou desativar um termo da curadoria.
export async function PATCH(
  request: Request,
  context: RouteContext<'/api/catalog/olfactory-terms/[termId]'>,
) {
  const { termId } = await context.params;
  if (!isUuid(termId)) return notFound('Termo não encontrado.');
  return forward(
    `/catalog/olfactory-terms/${termId}`,
    { method: 'PATCH', body: JSON.stringify(await request.json()) },
    'Não foi possível salvar o termo.',
  );
}
