import { NextResponse } from 'next/server';
import { ApiRequestError, backendAuthenticatedRequest } from '@/lib/session';

const allowed = [
  /^company$/,
  /^company\/profit-distribution$/,
  /^users$/,
  /^users\/invitations$/,
  /^users\/[0-9a-f-]{36}$/,
  /^catalog\/(categories|brands)$/,
  /^catalog\/(categories|brands)\/[0-9a-f-]{36}(?:\/(?:deactivate|reactivate))?$/,
  /^integrations\/clients$/,
  /^integrations\/clients\/[0-9a-f-]{36}\/(?:revoke|webhook)$/,
  /^integrations\/events$/,
  /^integrations\/events\/[0-9a-f-]{36}\/retry$/,
  /^integrations\/settings$/,
  /^delivery\/settings$/,
  /^payment-gateway\/infinitepay$/,
];

type SettingsContext = { params: Promise<{ path: string[] }> };

async function forward(
  request: Request,
  context: SettingsContext,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
) {
  const target = (await context.params).path.join('/');
  // Só a lista de eventos usa filtro e página na URL, e só esses campos.
  let query = '';
  if (target === 'integrations/events') {
    const incoming = new URL(request.url).searchParams;
    const params = new URLSearchParams();
    for (const key of ['status', 'page', 'pageSize']) {
      const value = incoming.get(key);
      if (value && /^[a-z0-9_]{1,20}$/i.test(value)) params.set(key, value);
    }
    query = params.size ? `?${params.toString()}` : '';
  }
  if (!allowed.some((pattern) => pattern.test(target)))
    return NextResponse.json(
      { message: 'Recurso de configuração inválido.' },
      { status: 404 },
    );
  try {
    const body =
      method === 'GET' || method === 'DELETE'
        ? undefined
        : JSON.stringify(await request.json().catch(() => ({})));
    return NextResponse.json(
      await backendAuthenticatedRequest(`/${target}${query}`, {
        method,
        body,
      }),
    );
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível salvar a configuração.',
      },
      { status: error instanceof ApiRequestError ? error.status : 502 },
    );
  }
}

export function GET(request: Request, context: SettingsContext) {
  return forward(request, context, 'GET');
}
export function POST(request: Request, context: SettingsContext) {
  return forward(request, context, 'POST');
}
export function PATCH(request: Request, context: SettingsContext) {
  return forward(request, context, 'PATCH');
}
export function PUT(request: Request, context: SettingsContext) {
  return forward(request, context, 'PUT');
}
export function DELETE(request: Request, context: SettingsContext) {
  return forward(request, context, 'DELETE');
}
