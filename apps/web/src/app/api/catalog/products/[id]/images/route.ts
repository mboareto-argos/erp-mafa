import { NextResponse } from 'next/server';
import {
  ApiRequestError,
  backendAuthenticatedRequest,
  getSession,
} from '@/lib/session';
import { deleteFile, saveFile, StorageNotConfiguredError } from '@/lib/storage';

// Fase 2, PR-C (ADR-0009, item 2; ADR-0003): mais uma foto do produto, com
// papel. O web grava o arquivo e a API guarda a URL; se a API recusar, o
// arquivo é apagado. Permissão e empresa são conferidas antes de gravar e de
// novo pela API.

const MAX_BYTES = 3 * 1024 * 1024; // a foto chega reduzida pelo navegador
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/png': 'png',
};
const ROLES = new Set(['frasco', 'ambiente_claro', 'ambiente_escuro']);

type Session = { permissions: string[]; company: { id: string } };

export async function POST(
  request: Request,
  context: RouteContext<'/api/catalog/products/[id]/images'>,
) {
  const { id } = await context.params;
  try {
    const session = (await getSession()) as Session | null;
    if (!session)
      throw new ApiRequestError(401, 'Sessão expirada. Faça login novamente.');
    if (!session.permissions.includes('manage_catalog'))
      throw new ApiRequestError(
        403,
        'Você não tem permissão para alterar fotos de produtos.',
      );
    const product = (await backendAuthenticatedRequest(
      `/catalog/products/${id}`,
    )) as { id: string };

    const form = await request.formData();
    const file = form.get('file');
    const role = String(form.get('role') ?? '');
    if (!(file instanceof Blob) || file.size === 0)
      return NextResponse.json({ message: 'Envie uma foto.' }, { status: 400 });
    if (!ROLES.has(role))
      return NextResponse.json(
        { message: 'Escolha o papel da foto.' },
        { status: 400 },
      );
    const extension = TYPES[file.type];
    if (!extension)
      return NextResponse.json(
        { message: 'Formato não suportado. Use JPG, PNG ou WebP.' },
        { status: 415 },
      );
    if (file.size > MAX_BYTES)
      return NextResponse.json(
        { message: 'Foto muito grande (máximo 3 MB).' },
        { status: 413 },
      );

    const path = `companies/${session.company.id}/products/${product.id}/${crypto.randomUUID()}.${extension}`;
    const url = await saveFile(path, file, file.type);
    try {
      return NextResponse.json(
        await backendAuthenticatedRequest(
          `/catalog/products/${product.id}/images`,
          { method: 'POST', body: JSON.stringify({ url, role }) },
        ),
      );
    } catch (error) {
      await deleteFile(url);
      throw error;
    }
  } catch (error) {
    const status =
      error instanceof ApiRequestError
        ? error.status
        : error instanceof StorageNotConfiguredError
          ? 503
          : 502;
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível salvar a foto.',
      },
      { status },
    );
  }
}
