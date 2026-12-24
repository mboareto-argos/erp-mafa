import 'server-only';
import type { StorefrontProductSummary } from '@erp-mafa/storefront-contracts';

type Image = NonNullable<StorefrontProductSummary['image']>;

// Fotos do Vercel Blob já vêm com o endereço completo. No ambiente local sem
// Blob, o ERP guarda `/uploads/...`, servido pelo web: ERP_UPLOADS_BASE_URL
// completa o endereço. Sem ela, o site mostra a ilustração no lugar da foto.
export function presentImage(
  image: Image | null,
  uploadsBase = process.env.ERP_UPLOADS_BASE_URL,
): Image | null {
  if (!image) return null;
  if (image.url.startsWith('https://')) return image;
  if (!uploadsBase || !image.url.startsWith('/uploads/')) return null;
  return { ...image, url: uploadsBase.replace(/\/$/, '') + image.url };
}
