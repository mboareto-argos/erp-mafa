import { describe, expect, it } from 'vitest';
import { item, profile, variant } from '@/test/items';
import {
  browse,
  catalogHref,
  filterGroups,
  readSelection,
  toggle,
} from './filters';
import { alternatives, sameLine, similar } from './related';
import { search } from './search';

const intenso = item('intenso', {
  gender: 'masculino',
  line: 'Asad',
  variants: [
    variant({ price: '260' }),
    variant({ type: 'decant', volumeMl: '10', price: '55' }),
  ],
  profile: profile({
    axes: { doce: 6, fresco: 2, intenso: 9 },
    contexts: { encontro: 95, noite: 95, trabalho: 40 },
    notes: ['Pimenta-preta'],
    references: [{ name: 'Sauvage Elixir', brand: 'Dior' }],
  }),
});
const fresco = item('fresco', {
  gender: 'masculino',
  variants: [variant({ price: '180' })],
  profile: profile({
    axes: { doce: 2, fresco: 9, intenso: 5 },
    contexts: { trabalho: 90, verao: 95 },
  }),
});
const doce = item('doce', {
  gender: 'feminino',
  brand: 'Bath & Body Works',
  variants: [variant({ price: '120' })],
  profile: profile({ axes: { doce: 9, fresco: 3, intenso: 6 } }),
});
const splash = item('splash', {
  line: 'Asad',
  variants: [variant({ type: 'splash', price: '80' })],
});
const semFicha = item('sem-ficha', { variants: [variant({ price: '300' })] });
const items = [intenso, fresco, doce, splash, semFicha];
const slugs = (list: { slug: string }[]) => list.map(({ slug }) => slug);

describe('busca', () => {
  it('entende tipo, público, sensação e ocasião', () => {
    const result = search('masculino para trabalhar', items);
    expect(slugs(result.items)).toEqual(['fresco']);
    expect(result.understood).toEqual(['Masculino', 'Trabalho']);
    expect(result.reasons.fresco).toEqual(['Masculino', 'Trabalho']);
    expect(slugs(search('body splash', items).items)).toEqual(['splash']);
  });

  it('respeita o limite de preço, inclusive nos mais próximos', () => {
    const result = search('doce até R$ 100', items);
    expect(result.exact).toBe(false);
    expect(result.items.every((i) => i.slug === 'splash')).toBe(true);
  });

  it('acha por nota, por referência e por marca com "Body" no nome', () => {
    expect(slugs(search('pimenta', items).items)).toEqual(['intenso']);
    expect(slugs(search('parecido com sauvage', items).items)).toEqual([
      'intenso',
    ]);
    expect(slugs(search('bath & body works', items).items)).toEqual(['doce']);
  });

  it('entende negação e não afirma nada de produto sem ficha', () => {
    const found = slugs(search('nada doce', items).items);
    expect(found).toContain('fresco');
    expect(found).not.toContain('doce');
    expect(found).not.toContain('sem-ficha');
  });

  it('sem nada parecido, devolve vazio', () => {
    expect(search('xyzabc', items)).toMatchObject({ items: [], exact: false });
  });
});

describe('filtros pelo endereço', () => {
  const groups = filterGroups(items);

  it('só oferece opção que tem produto', () => {
    const tipos = groups.find(({ key }) => key === 'tipo')?.options;
    expect(tipos?.map(({ value }) => value)).toEqual(['perfume', 'splash']);
    expect(groups.some(({ key }) => key === 'familia')).toBe(false);
  });

  it('ignora filtro, valor e ordem que não existem', () => {
    const selection = readSelection(
      { tipo: ['perfume', '<script>'], hacker: '1', ordem: 'custo', q: ' a ' },
      groups,
    );
    expect(selection).toEqual({
      query: 'a',
      sort: 'relevancia',
      filters: { tipo: ['perfume'] },
    });
  });

  it('ida e volta: a seleção vira endereço e o endereço vira a seleção', () => {
    const selection = {
      query: 'doce & leve',
      sort: 'menor-preco',
      filters: { tipo: ['perfume', 'splash'], decant: ['10'] },
    };
    const url = new URL(catalogHref(selection), 'http://site.test');
    const params = Object.fromEntries(
      [...new Set(url.searchParams.keys())].map((key) => [
        key,
        url.searchParams.getAll(key),
      ]),
    );
    expect(readSelection(params, groups)).toEqual(selection);
    expect(catalogHref({ query: '', sort: 'relevancia', filters: {} })).toBe(
      '/catalogo',
    );
  });

  it('marca, desmarca e combina grupos', () => {
    let selection = readSelection({}, groups);
    selection = toggle(selection, 'para', 'masculino');
    selection = toggle(selection, 'preco', 'ate-180');
    expect(slugs(browse(items, selection).items)).toEqual(['fresco']);
    selection = toggle(selection, 'preco', 'ate-180');
    expect(selection.filters).toEqual({ para: ['masculino'] });
    expect(
      slugs(browse(items, { ...selection, sort: 'menor-preco' }).items),
    ).toEqual(['fresco', 'intenso']);
  });
});

describe('relacionados', () => {
  it('compara só o mesmo tipo, com ficha e público compatível', () => {
    expect(slugs(similar(intenso, items))).toEqual(['fresco']);
    expect(similar(semFicha, items)).toEqual([]);
  });

  it('mostra a mesma fragrância em outro formato', () => {
    expect(slugs(sameLine(intenso, items))).toEqual(['splash']);
    expect(sameLine(fresco, items)).toEqual([]);
  });

  it('não repete a mesma alternativa em dois passos', () => {
    expect(
      alternatives(intenso, items).map(({ label, item: other }) => [
        label,
        other.slug,
      ]),
    ).toEqual([['Mais fresca', 'fresco']]);
  });
});
