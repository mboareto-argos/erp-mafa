import {
  axis,
  context,
  GENDER_LABEL,
  isDecant,
  mainVariant,
  PRODUCT_TYPES,
  productType,
  TYPE_INFO,
  volume,
  type Item,
} from './model';
import { search } from './search';

// Todo o estado do catálogo fica no endereço: dá para voltar, recarregar e
// mandar o link de uma busca.
export type Option = { value: string; label: string };
export type FilterGroup = { key: string; label: string; options: Option[] };
export type RawParams = Record<string, string | string[] | undefined>;
export type Selection = {
  query: string;
  sort: string;
  filters: Record<string, string[]>;
};

type Definition = {
  key: string;
  label: string;
  /** Opções possíveis; só aparece a que tem ao menos um produto. */
  options: (items: Item[]) => Option[];
  test: (item: Item, value: string) => boolean;
  /** Todas as opções marcadas, em vez de qualquer uma. */
  every?: boolean;
};

const LEVELS: Option[] = [
  { value: 'baixo', label: 'Leve' },
  { value: 'medio', label: 'Médio' },
  { value: 'alto', label: 'Alto' },
];
const level = (value: number) =>
  value >= 8 ? 'alto' : value >= 5 ? 'medio' : 'baixo';

const PRICE_BANDS = [
  { value: 'ate-180', label: 'Até R$ 180', min: 0, max: 180 },
  { value: '180-250', label: 'R$ 180 a R$ 250', min: 180, max: 250 },
  { value: '250-300', label: 'R$ 250 a R$ 300', min: 250, max: 300 },
  { value: 'acima-300', label: 'Acima de R$ 300', min: 300, max: Infinity },
];

function unique(options: Option[]) {
  return [...new Map(options.map((o) => [o.value, o])).values()].sort((a, b) =>
    a.label.localeCompare(b.label, 'pt-BR'),
  );
}

const axisFilter = (key: string, label: string, code: string): Definition => ({
  key,
  label,
  options: () => LEVELS,
  test: (item, value) => {
    const current = axis(item.profile, code);
    return current !== null && level(current) === value;
  },
});

const contextFilter = (
  key: string,
  label: string,
  groups: string[],
  min: number,
  every = false,
): Definition => ({
  key,
  label,
  every,
  options: (items) =>
    unique(
      items.flatMap((item) =>
        (item.profile?.contexts ?? [])
          .filter((entry) => entry.group && groups.includes(entry.group))
          .map((entry) => ({ value: entry.code, label: entry.name })),
      ),
    ),
  test: (item, value) => (context(item.profile, value) ?? 0) >= min,
});

const DEFINITIONS: Definition[] = [
  {
    key: 'tipo',
    label: 'Tipo de produto',
    options: () =>
      PRODUCT_TYPES.map((value) => ({ value, label: TYPE_INFO[value].plural })),
    test: (item, value) => productType(item) === value,
  },
  {
    key: 'para',
    label: 'Para quem',
    options: () =>
      Object.entries(GENDER_LABEL).map(([value, label]) => ({ value, label })),
    test: (item, value) => item.gender === value,
  },
  {
    key: 'marca',
    label: 'Marca',
    options: (items) =>
      unique(
        items.flatMap((item) =>
          item.brand ? { value: item.brand, label: item.brand } : [],
        ),
      ),
    test: (item, value) => item.brand === value,
  },
  {
    key: 'preco',
    label: 'Faixa de preço',
    options: () => PRICE_BANDS.map(({ value, label }) => ({ value, label })),
    test: (item, value) => {
      const band = PRICE_BANDS.find((entry) => entry.value === value);
      const price = Number(mainVariant(item).price);
      return !!band && price > band.min && price <= band.max;
    },
  },
  {
    key: 'sensacao',
    label: 'Sensação',
    options: (items) =>
      unique(
        items.flatMap((item) =>
          (item.profile?.sensations ?? []).map((entry) => ({
            value: entry.code,
            label: entry.name,
          })),
        ),
      ),
    test: (item, value) =>
      !!item.profile?.sensations.some((entry) => entry.code === value),
  },
  {
    key: 'familia',
    label: 'Família olfativa',
    options: (items) =>
      unique(
        items.flatMap((item) =>
          item.family
            ? { value: item.family.code, label: item.family.name }
            : [],
        ),
      ),
    test: (item, value) => item.family?.code === value,
  },
  axisFilter('intensidade', 'Intensidade', 'intenso'),
  axisFilter('docura', 'Nível de doçura', 'doce'),
  axisFilter('frescor', 'Nível de frescor', 'fresco'),
  contextFilter('ocasiao', 'Ocasião', ['ocasiao', 'periodo'], 75, true),
  contextFilter('estacao', 'Estação do ano', ['estacao'], 80),
  contextFilter('clima', 'Clima', ['clima'], 70),
  {
    key: 'decant',
    label: 'Decants',
    options: (items) =>
      [
        ...new Set(
          items.flatMap((item) =>
            item.variants.filter(isDecant).flatMap((v) => v.volumeMl ?? []),
          ),
        ),
      ]
        .sort((a, b) => Number(a) - Number(b))
        .map((volumeMl) => ({
          value: volumeMl,
          label: `Decant de ${volume({ volumeMl })}`,
        })),
    test: (item, value) =>
      item.variants.some((v) => isDecant(v) && v.volumeMl === value),
  },
];

export const SORTS: Option[] = [
  { value: 'relevancia', label: 'Relevância' },
  { value: 'menor-preco', label: 'Menor preço' },
  { value: 'maior-preco', label: 'Maior preço' },
  { value: 'mais-doce', label: 'Mais doce' },
  { value: 'mais-fresco', label: 'Mais fresco' },
  { value: 'mais-marcante', label: 'Mais marcante' },
  { value: 'nome', label: 'Nome' },
];

const price = (item: Item) => Number(mainVariant(item).price);
const byAxis = (code: string) => (a: Item, b: Item) =>
  (axis(b.profile, code) ?? -1) - (axis(a.profile, code) ?? -1);
const COMPARE: Record<string, (a: Item, b: Item) => number> = {
  'menor-preco': (a, b) => price(a) - price(b),
  'maior-preco': (a, b) => price(b) - price(a),
  'mais-doce': byAxis('doce'),
  'mais-fresco': byAxis('fresco'),
  'mais-marcante': byAxis('intenso'),
  nome: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
};

export const MAX_QUERY = 120;

/** Grupos com as opções que têm produto. Grupo sem escolha não aparece. */
export function filterGroups(items: Item[]): FilterGroup[] {
  return DEFINITIONS.map(({ key, label, options, test }) => ({
    key,
    label,
    options: options(items).filter((option) =>
      items.some((item) => test(item, option.value)),
    ),
  })).filter((group) => group.options.length > 0);
}

/** Lê o endereço. Filtro ou valor que não existe é ignorado. */
export function readSelection(
  params: RawParams,
  groups: FilterGroup[],
): Selection {
  const list = (key: string) => {
    const value = params[key];
    return value === undefined ? [] : Array.isArray(value) ? value : [value];
  };
  const sort = list('ordem')[0];
  return {
    query: (list('q')[0] ?? '').trim().slice(0, MAX_QUERY),
    sort: SORTS.some((option) => option.value === sort) ? sort : SORTS[0].value,
    filters: Object.fromEntries(
      groups.flatMap(({ key, options }) => {
        const chosen = list(key);
        const valid = options
          .map((option) => option.value)
          .filter((value) => chosen.includes(value));
        return valid.length ? [[key, valid]] : [];
      }),
    ),
  };
}

export function catalogHref({ query, sort, filters }: Selection) {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  for (const [key, values] of Object.entries(filters))
    for (const value of values) params.append(key, value);
  if (sort !== SORTS[0].value) params.set('ordem', sort);
  const text = params.toString();
  return text ? `/catalogo?${text}` : '/catalogo';
}

export function toggle(selection: Selection, key: string, value: string) {
  const current = selection.filters[key] ?? [];
  const next = current.includes(value)
    ? current.filter((entry) => entry !== value)
    : [...current, value];
  const filters = { ...selection.filters, [key]: next };
  if (!next.length) delete filters[key];
  return { ...selection, filters };
}

export function browse(items: Item[], selection: Selection) {
  const result = search(selection.query, items);
  const filtered = result.items.filter((item) =>
    DEFINITIONS.every(({ key, test, every }) => {
      const values = selection.filters[key];
      if (!values?.length) return true;
      const check = (value: string) => test(item, value);
      return every ? values.every(check) : values.some(check);
    }),
  );
  const compare = COMPARE[selection.sort];
  return {
    ...result,
    items: compare ? [...filtered].sort(compare) : filtered,
  };
}
