import { NextResponse } from 'next/server';
import { ApiRequestError, backendAuthenticatedRequest } from '@/lib/session';

// Fase 2: cria uma variação do produto (a API valida permissão e regras).
export async function POST(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/variants'>,
) {
  const { id } = await context.params;
  try {
    return NextResponse.json(
      await backendAuthenticatedRequest(`/catalog/products/${id}/variants`, {
        method: 'POST',
        body: JSON.stringify(await request.json()),
      }),
      { status: 201 },
    );
  } catch (error) {
    const status = error instanceof ApiRequestError ? error.status : 502;
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível criar a variação.',
      },
      { status },
    );
  }
}
