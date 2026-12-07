import { NextResponse } from 'next/server';
import { erpApiConfigFromEnv } from '@/lib/server/erp-api';
import { runDiagnostics } from '@/lib/server/diagnostics';

export const dynamic = 'force-dynamic';

// GET /api/diagnostico: confere a conexão com a API de canal do ERP e com o
// banco do site, no servidor. Resposta só com estados.
export async function GET() {
  const result = await runDiagnostics({
    erpConfig: erpApiConfigFromEnv(),
    checkDatabase: process.env.STOREFRONT_DATABASE_URL
      ? async () => {
          const { prisma } = await import('@/lib/server/db');
          await prisma.$queryRaw`SELECT 1`;
        }
      : null,
    logFailure: (check, reason) =>
      console.error(
        JSON.stringify({ evento: 'diagnostico_falhou', check, motivo: reason }),
      ),
  });
  const healthy = result.erp === 'ok' && result.banco === 'ok';
  return NextResponse.json(result, {
    status: healthy ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
