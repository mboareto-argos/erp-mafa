import { describe, expect, it } from 'vitest';
import type { StorefrontProductDetail } from '@erp-mafa/storefront-contracts';
import nextConfig from '../../next.config';
import { item } from '@/test/items';
import sitemap from '@/app/sitemap';
import { productJsonLd } from './json-ld';
import { INDEXING_ENABLED, whatsappLink } from './site';

describe('fora dos buscadores até o lançamento (D45)', () => {
  it('todas as rotas saem com noindex e o sitemap fica vazio', async () => {
    expect(INDEXING_ENABLED).toBe(false);
    const [rule] = (await nextConfig.headers?.()) ?? [];
    expect(rule.source).toBe('/:path*');
    expect(rule.headers).toContainEqual({
      key: 'X-Robots-Tag',
      value: 'noindex, nofollow',
    });
    expect(await sitemap()).toEqual([]);
  });
});

describe('dados estruturados', () => {
  it('texto do cadastro não fecha a tag do script', () => {
    const { profile: olfactory, ...base } = item('asad', {
      name: '</script><script>alert(1)</script>',
    });
    const product = {
      ...base,
      olfactory,
      images: [],
      longDescription: null,
    } as unknown as StorefrontProductDetail;
    const text = productJsonLd(product, new URL('https://site.test'));
    expect(text).not.toContain('<');
    expect(JSON.parse(text)).toMatchObject({
      name: '</script><script>alert(1)</script>',
      url: 'https://site.test/produto/asad',
      offers: [{ price: '200', priceCurrency: 'BRL' }],
    });
  });
});

describe('atendimento', () => {
  it('sem número válido, não há botão', () => {
    expect(whatsappLink('Oi', {} as NodeJS.ProcessEnv)).toBeNull();
    const env = { STORE_WHATSAPP: '+55 (11) 90000-0000' };
    expect(whatsappLink('Oi, tudo bem?', env as never)).toBe(
      'https://wa.me/5511900000000?text=Oi%2C%20tudo%20bem%3F',
    );
  });
});
