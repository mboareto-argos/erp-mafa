import { describe, expect, it } from 'vitest';
import {
  findByCode,
  siteMargin,
  nextImageRole,
  searchProducts,
  sellableItems,
  slugify,
  type CatalogProduct,
} from './catalog';

const product = (
  id: string,
  name: string,
  sku: string,
  barcode: string | null = null,
  status = 'active',
): CatalogProduct => ({
  id,
  name,
  sku,
  status,
  variants: [{ id: `v${id}`, barcode }],
  prices: [{ salePrice: '100' }],
});
const yara = product('1', 'Yara EDP 100 ml', 'LAT-YARA-100', '6291108730515');
const bbw = product(
  '2',
  'Body splash Japanese Cherry',
  'BBW-JPS-236',
  '667555123451',
);
const sem = product('3', 'Decant teste', 'DEC-1');
const off = product('4', 'Inativo', 'OFF-1', '7890000000001', 'inactive');

describe('findByCode (código bipado)', () => {
  it('acha pelo código de barras, depois pelo SKU (sem caixa)', () => {
    expect(findByCode([yara, bbw, sem], '6291108730515')?.id).toBe('1');
    expect(findByCode([yara, bbw, sem], 'dec-1')?.id).toBe('3');
    expect(findByCode([yara, bbw, sem], '000')).toBeUndefined();
    expect(findByCode([yara], '  ')).toBeUndefined();
  });

  it('UPC-A (12 dígitos) e o mesmo número como EAN-13 com zero são o mesmo produto', () => {
    expect(findByCode([bbw], '0667555123451')?.id).toBe('2');
    const savedAsEan = product('5', 'X', 'X-1', '0667555123451');
    expect(findByCode([savedAsEan], '667555123451')?.id).toBe('5');
  });

  it('ignora produto inativo', () => {
    expect(findByCode([off], '7890000000001')).toBeUndefined();
  });
});

describe('searchProducts', () => {
  it('busca também pelo código de barras e põe o código exato primeiro', () => {
    expect(searchProducts([bbw, yara], '62911087').map((p) => p.id)).toEqual([
      '1',
    ]);
    expect(searchProducts([bbw, yara], '6291108730515')[0].id).toBe('1');
    expect(searchProducts([bbw, yara, sem], 'edp').map((p) => p.id)).toEqual([
      '1',
    ]);
  });
});

describe('sellableItems (Fase 2: uma linha por variação ativa)', () => {
  const asad: CatalogProduct = {
    id: 'p1',
    name: 'Asad',
    sku: 'LAT-ASAD',
    status: 'active',
    prices: [{ salePrice: '300' }],
    variants: [
      {
        id: 'f',
        skuVariant: 'LAT-ASAD',
        barcode: '6291108730001',
        type: 'frasco',
        volumeMl: '100',
        status: 'active',
        prices: [{ salePrice: '300' }],
      },
      {
        id: 'd',
        skuVariant: 'LAT-ASAD-D5',
        barcode: null,
        type: 'decant',
        volumeMl: '5.00',
        status: 'active',
        prices: [{ salePrice: '29.9' }],
      },
      {
        id: 'x',
        skuVariant: 'LAT-ASAD-D10',
        type: 'decant',
        volumeMl: '10',
        status: 'inactive',
        prices: [{ salePrice: '49.9' }],
      },
    ],
  };

  it('abre o produto em uma linha por variação ativa, com nome, SKU e preço próprios', () => {
    const items = sellableItems([asad]);
    expect(
      items.map((item) => [item.name, item.sku, item.prices[0]?.salePrice]),
    ).toEqual([
      ['Asad · Frasco 100 ml', 'LAT-ASAD', '300'],
      ['Asad · Decant 5 ml', 'LAT-ASAD-D5', '29.9'],
    ]);
    expect(items.every((item) => item.variants.length === 1)).toBe(true);
    expect(findByCode(items, 'lat-asad-d5')?.variants[0].id).toBe('d');
    expect(findByCode(items, '6291108730001')?.variants[0].id).toBe('f');
  });

  it('produto antigo, com uma variação sem tipo, continua igual', () => {
    expect(sellableItems([yara])).toEqual([yara]);
  });
});

describe('slugify (endereço do produto no site)', () => {
  it('tira acentos, pontuação e espaços repetidos', () => {
    expect(slugify('  Asad — Lattafa  Eau de Parfum 100 ml ')).toBe(
      'asad-lattafa-eau-de-parfum-100-ml',
    );
    expect(slugify('Ámbar & Baunilha')).toBe('ambar-baunilha');
  });

  it('nunca termina com hífen mesmo quando corta em 120 caracteres', () => {
    const slug = slugify(`${'a'.repeat(119)} b`);
    expect(slug.length).toBeLessThanOrEqual(120);
    expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('devolve vazio quando não sobra nada', () => {
    expect(slugify('—!?')).toBe('');
  });
});

describe('nextImageRole (papel sugerido para a próxima foto)', () => {
  it('segue frasco, ambiente claro e ambiente escuro', () => {
    expect([0, 1, 2, 5].map(nextImageRole)).toEqual([
      'frasco',
      'ambiente_claro',
      'ambiente_escuro',
      'ambiente_escuro',
    ]);
  });
});

describe('siteMargin (Fase 3, PR-B, D20)', () => {
  it('desconta custo e custo logístico do preço do site', () => {
    // R$ 249,90 − R$ 120,00 − R$ 15,00 = R$ 114,90 (46,0%)
    expect(siteMargin('249.9', '120', '15')).toEqual({
      cents: 11490,
      percent: 46,
    });
  });

  it('pode ficar negativa e não existe sem preço', () => {
    expect(siteMargin('20', '10', '15')).toEqual({ cents: -500, percent: -25 });
    expect(siteMargin('0', '10', '15')).toBeNull();
    expect(siteMargin(null, '10', '15')).toBeNull();
  });
});
