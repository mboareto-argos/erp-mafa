import { forward } from '@/lib/api-proxy';

// Linhas da fragrância (ADR-0009, item 2).
export async function GET() {
  return forward(
    '/catalog/fragrance-lines',
    undefined,
    'Não foi possível carregar as linhas.',
  );
}

export async function POST(request: Request) {
  return forward(
    '/catalog/fragrance-lines',
    { method: 'POST', body: JSON.stringify(await request.json()) },
    'Não foi possível criar a linha.',
  );
}
