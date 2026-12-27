import type { NextConfig } from 'next';
import { ROBOTS_HEADER } from './src/lib/site';

const nextConfig: NextConfig = {
  images: {
    // Fotos do ERP no Vercel Blob (ADR-0003). Nenhum outro endereço passa.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Fora dos buscadores até o lançamento (src/lib/site.ts).
          ...(ROBOTS_HEADER
            ? [{ key: 'X-Robots-Tag', value: ROBOTS_HEADER }]
            : []),
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      // Páginas ligadas a um pedido: o endereço não sai para outros sites
      // (ADR-0025, item 12).
      ...['/pedido/:path*', '/acompanhar', '/pagamento/:path*'].map(
        (source) => ({
          source,
          headers: [
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          ],
        }),
      ),
    ];
  },
};

export default nextConfig;
