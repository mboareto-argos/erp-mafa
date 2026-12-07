import { NextResponse } from 'next/server';
import { ApiRequestError, backendAuthenticatedRequest } from '@/lib/session';

// ADR-0018: o site volta a usar o preço da loja nesta variação.
export async function DELETE(
  _request: Request,
  context: RouteContext<'/api/catalog/products/[id]/variants/[variantId]/site-price'>,
) {
  const { id, variantId } = await context.params;
  try {
    return NextResponse.json(
      await backendAuthenticatedRequest(
        `/catalog/products/${id}/variants/${variantId}/site-price`,
        { method: 'DELETE' },
      ),
    );
  } catch (error) {
    const status = error instanceof ApiRequestError ? error.status : 502;
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível tirar o preço do site.',
      },
      { status },
    );
  }
}
