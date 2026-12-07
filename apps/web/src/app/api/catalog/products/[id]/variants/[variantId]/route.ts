import { NextResponse } from 'next/server';
import { ApiRequestError, backendAuthenticatedRequest } from '@/lib/session';

// Fase 2: edita a variação ou muda a situação dela ({ action }).
export async function PATCH(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/variants/[variantId]'>,
) {
  const { id, variantId } = await context.params;
  const base = `/catalog/products/${id}/variants/${variantId}`;
  try {
    const { action, ...fields } = (await request.json()) as {
      action?: 'activate' | 'deactivate';
    } & Record<string, unknown>;
    const result = action
      ? await backendAuthenticatedRequest(
          `${base}/${action === 'activate' ? 'reactivate' : 'deactivate'}`,
          { method: 'PATCH' },
        )
      : await backendAuthenticatedRequest(base, {
          method: 'PATCH',
          body: JSON.stringify(fields),
        });
    return NextResponse.json(result);
  } catch (error) {
    const status = error instanceof ApiRequestError ? error.status : 502;
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível atualizar a variação.',
      },
      { status },
    );
  }
}
