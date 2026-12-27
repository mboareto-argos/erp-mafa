import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import {
  checkoutEnabled,
  INDEXING_ENABLED,
  SITE_NAME,
  siteUrl,
  whatsappLink,
} from '@/lib/site';
import './globals.css';

// Fontes do protótipo, dos pacotes @fontsource (licença OFL): ficam no
// repositório de pacotes e o build não depende do Google.
const display = localFont({
  src: [
    {
      path: '../../node_modules/@fontsource/baskervville/files/baskervville-latin-400-normal.woff2',
      style: 'normal',
    },
    {
      path: '../../node_modules/@fontsource/baskervville/files/baskervville-latin-400-italic.woff2',
      style: 'italic',
    },
  ],
  variable: '--font-display',
  fallback: ['Baskerville', 'Georgia', 'serif'],
});
const body = localFont({
  src: '../../node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-body',
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
});
const arabic = localFont({
  src: '../../node_modules/@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-400-normal.woff2',
  variable: '--font-arabic',
  preload: false,
  adjustFontFallback: false,
  fallback: ['serif'],
});

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description:
    'Perfumes árabes e produtos selecionados de beleza e autocuidado, com entrega no ABC Paulista.',
  openGraph: { siteName: SITE_NAME, locale: 'pt_BR', type: 'website' },
  formatDetection: { telephone: false },
  // Fora dos buscadores até o lançamento (src/lib/site.ts).
  robots: { index: INDEXING_ENABLED, follow: INDEXING_ENABLED },
};

export const viewport: Viewport = { themeColor: '#12100d' };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const helpLink = whatsappLink(
    'Olá! Estou no site da MAFA Store e gostaria de ajuda para escolher uma fragrância.',
  );
  return (
    <html
      lang="pt-BR"
      className={`${display.variable} ${body.variable} ${arabic.variable}`}
    >
      <body>
        <a className="skip" href="#conteudo">
          Ir para o conteúdo
        </a>
        <SiteHeader helpLink={helpLink} shop={checkoutEnabled()} />
        <main id="conteudo" tabIndex={-1}>
          {children}
        </main>
        <SiteFooter helpLink={helpLink} />
      </body>
    </html>
  );
}
