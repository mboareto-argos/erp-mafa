import Image from 'next/image';
import type { StorefrontProductSummary } from '@erp-mafa/storefront-contracts';

// Foto do produto. Sem foto aprovada, uma ilustração neutra: nunca a foto de
// outro produto.
export function Bottle({
  image,
  name,
  className,
  sizes,
  priority = false,
  eager = false,
  decorative = false,
}: {
  image: StorefrontProductSummary['image'];
  name: string;
  className?: string;
  sizes: string;
  priority?: boolean;
  /** Visível ao abrir a página: não espera a rolagem. */
  eager?: boolean;
  decorative?: boolean;
}) {
  if (!image)
    return (
      <svg
        className={className}
        viewBox="0 0 120 180"
        {...(decorative
          ? { 'aria-hidden': true }
          : { role: 'img', 'aria-label': `${name}, ainda sem foto` })}
      >
        <g fill="none" stroke="#a8925f" strokeWidth="1.500">
          <path
            d="M44 12h32v26H44zM50 38h20v12H50z"
            fill="#c49a28"
            fillOpacity=".25"
          />
          <path
            d="M38 50h44c12 0 18 8 18 20v80c0 12-6 18-18 18H38c-12 0-18-6-18-18V70c0-12 6-20 18-20Z"
            fill="#fbf8f3"
            fillOpacity=".75"
          />
          <path d="M20 96h80" strokeOpacity=".5" />
          <path d="M42 128a18 18 0 0 1 36 0M50 128a10 10 0 0 1 20 0" />
        </g>
      </svg>
    );
  return (
    <Image
      className={className}
      src={image.url}
      alt={decorative ? '' : (image.alt ?? `Frasco de ${name}`)}
      width={640}
      height={800}
      sizes={sizes}
      preload={priority}
      loading={eager ? 'eager' : undefined}
      // Só o Vercel Blob passa pelo otimizador (next.config.ts).
      unoptimized={!image.url.startsWith('https://')}
    />
  );
}
