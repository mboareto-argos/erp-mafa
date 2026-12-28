import { after, NextResponse, type NextRequest } from 'next/server';
import { logFailure } from '@/lib/server/log';
import { accessCookie } from '@/lib/server/order-access';
import { notifyCustomer, paymentReturned } from '@/lib/server/orders';
import { allowed, orderDeps } from '@/lib/server/shop';

const REF = /^[\x21-\x7e]{1,200}$/;

// Volta da página de pagamento (ADR-0025, itens 13 a 15): confere no ERP,
// troca o identificador por um cookie e tira os parâmetros do endereço.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const query = request.nextUrl.searchParams;
  const [orderNsu, slug, transactionNsu] = [
    'order_nsu',
    'slug',
    'transaction_nsu',
  ].map((name) => query.get(name) ?? '');
  const refs = [orderNsu, slug, transactionNsu].every((v) => REF.test(v))
    ? { orderNsu, slug, transactionNsu }
    : null;

  let result: Awaited<ReturnType<typeof paymentReturned>> = null;
  try {
    if (/^[\w-]{43}$/.test(token) && (await allowed('pagamento'))) {
      const deps = orderDeps();
      result = await paymentReturned(deps, token, refs);
      const order = result?.order;
      if (order)
        after(() =>
          notifyCustomer(deps, order).catch((error) =>
            logFailure('email_do_pedido', error),
          ),
        );
    }
  } catch (error) {
    logFailure('volta_do_pagamento', error);
  }
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location: result ? `/pedido/${result.order.id}` : '/acompanhar',
      'Cache-Control': 'no-store',
    },
  });
  if (result?.firstUse) response.cookies.set(accessCookie(result.order));
  return response;
}
