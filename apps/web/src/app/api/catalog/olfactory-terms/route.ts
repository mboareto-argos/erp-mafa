import { forward } from '@/lib/api-proxy';

// Fase 2, PR-D: listas da curadoria.
export async function GET() {
  return forward(
    '/catalog/olfactory-terms',
    undefined,
    'Não foi possível carregar as listas.',
  );
}

export async function POST(request: Request) {
  return forward(
    '/catalog/olfactory-terms',
    { method: 'POST', body: JSON.stringify(await request.json()) },
    'Não foi possível criar o termo.',
  );
}
