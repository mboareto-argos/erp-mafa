import { NextResponse } from 'next/server';
import { forward } from '@/lib/api-proxy';
import { ApiRequestError, backendAuthenticatedRequest } from '@/lib/session';
import { deleteFile } from '@/lib/storage';

// Fase 2, PR-C: papel da foto, e remoção (a API devolve a URL; o web apaga o
// arquivo só depois de a API aceitar).
export async function PATCH(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/images/[imageId]'>,
) {
  const { id, imageId } = await context.params;
  return forward(
    `/catalog/products/${id}/images/${imageId}`,
    { method: 'PATCH', body: JSON.stringify(await request.json()) },
    'Não foi possível alterar a foto.',
  );
}

export async function DELETE(
  _request: Request,
  context: RouteContext<'/api/catalog/products/[id]/images/[imageId]'>,
) {
  const { id, imageId } = await context.params;
  try {
    const result = (await backendAuthenticatedRequest(
      `/catalog/products/${id}/images/${imageId}`,
      { method: 'DELETE' },
    )) as { removedUrl?: string };
    await deleteFile(result.removedUrl);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível remover a foto.',
      },
      { status: error instanceof ApiRequestError ? error.status : 502 },
    );
  }
}
