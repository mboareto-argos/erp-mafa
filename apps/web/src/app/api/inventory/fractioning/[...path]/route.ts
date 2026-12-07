import { NextResponse } from 'next/server';
import { ApiRequestError, backendAuthenticatedRequest } from '@/lib/session';

// Fase 2, PR-E (ADR-0006): abrir frasco, fracionar e reverter. Só os três
// caminhos abaixo passam; permissão (adjust_stock) e isolamento por empresa
// são da API (TA-SEC-001).
const UUID = '[0-9a-f-]{36}';
const ALLOWED = [
  new RegExp('^bottles$'),
  new RegExp(`^bottles/${UUID}/fraction$`),
  new RegExp(`^operations/${UUID}/reverse$`),
];

export async function POST(
  request: Request,
  context: RouteContext<'/api/inventory/fractioning/[...path]'>,
) {
  const path = (await context.params).path.join('/');
  if (!ALLOWED.some((pattern) => pattern.test(path)))
    return NextResponse.json(
      { message: 'Operação inválida.' },
      { status: 404 },
    );
  try {
    const key = request.headers.get('Idempotency-Key');
    return NextResponse.json(
      await backendAuthenticatedRequest(`/inventory/fractioning/${path}`, {
        method: 'POST',
        body: JSON.stringify(await request.json()),
        headers: key ? { 'Idempotency-Key': key } : undefined,
      }),
    );
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível concluir a operação.',
      },
      { status: error instanceof ApiRequestError ? error.status : 502 },
    );
  }
}
