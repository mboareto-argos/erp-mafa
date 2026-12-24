import {
  allNotes,
  axis,
  brl,
  context,
  fold,
  isDecant,
  mainVariant,
  productType,
  type Item,
} from './model';

// Busca em linguagem simples, por regras locais (sem serviço externo). Cada
// trecho reconhecido vira um critério com nota de 0 a 1; `min` é o que o
// produto precisa atingir para aparecer.
type Criterion = {
  label: string | null;
  weight: number;
  min: number;
  score: (item: Item) => number;
};

const flag = (value: boolean) => (value ? 1 : 0);
const axisScore = (code: string) => (item: Item) =>
  (axis(item.profile, code) ?? 0) / 10;
const contextScore = (code: string) => (item: Item) =>
  (context(item.profile, code) ?? 0) / 100;
const typeScore = (type: string) => (item: Item) =>
  flag(productType(item) === type);
const accordScore = (pattern: RegExp) => (item: Item) =>
  flag(
    !!item.profile?.accords.some((accord) => pattern.test(fold(accord.name))),
  );
const genderScore = (gender: string) => (item: Item) =>
  item.gender === gender ? 1 : item.gender === 'compartilhavel' ? 0.6 : 0;

// [padrão, rótulo, nota, mínimo]
const RULES: [RegExp, string, (item: Item) => number, number][] = [
  [
    /\b(body ?splash\w*|splash\w*|body ?mist|mists?|bruma|nevoa)\b/,
    'Body splash',
    typeScore('splash'),
    1,
  ],
  [
    /\b(perfumed spray|body spray|sprays?)\b/,
    'Perfumed spray',
    typeScore('spray'),
    1,
  ],
  [
    /\b(locao|locoes|hidratante\w*|creme|lotion)\b/,
    'Loção',
    typeScore('locao'),
    1,
  ],
  [/\b(eau de parfum|edp|frasco)\b/, 'Perfume', typeScore('perfume'), 1],
  [
    /\b(feminin\w*|mulher|namorada|esposa|mae|para ela)\b/,
    'Feminino',
    genderScore('feminino'),
    0.6,
  ],
  [
    /\b(masculin\w*|homem|namorado|marido|pai|para ele)\b/,
    'Masculino',
    genderScore('masculino'),
    0.6,
  ],
  [
    /\b(unissex|compartilh\w*)\b/,
    'Compartilhável',
    (item) => flag(item.gender === 'compartilhavel'),
    1,
  ],
  [
    /\b(doce\w*|docinho|gourmand|sobremesa|adocicad\w*)\b/,
    'Doce',
    axisScore('doce'),
    0.6,
  ],
  [
    /\b(fresc\w*|leve\w*|refrescante\w*|banho|limpo)\b/,
    'Fresco',
    axisScore('fresco'),
    0.6,
  ],
  [/\b(amadeirad\w*|madeira\w*)\b/, 'Amadeirado', axisScore('amadeirado'), 0.5],
  [
    /\b(especiad\w*|especiaria\w*|picante)\b/,
    'Especiado',
    axisScore('especiado'),
    0.5,
  ],
  [/\b(flora\w*|flor|flores)\b/, 'Floral', axisScore('floral'), 0.5],
  [/\b(citric\w*)\b/, 'Cítrico', accordScore(/citric/), 1],
  [/\b(frutad\w*|frutas?)\b/, 'Frutado', accordScore(/frut|trop/), 1],
  [
    /\b(chama\w* atencao|marcante\w*|intens\w*|fortes?|poten\w*|presenca|projecao)\b/,
    'Chama atenção',
    axisScore('intenso'),
    0.7,
  ],
  [
    /\b(discret\w*|suave\w*|delicad\w*)\b/,
    'Discreto',
    (item) => {
      const intensity = axis(item.profile, 'intenso');
      return intensity === null || (item.profile?.projection ?? 5) > 3
        ? 0
        : 1 - intensity / 12;
    },
    0.4,
  ],
  [
    /\b(fixa\w*|dura\w*|duradour\w*)\b/,
    'Boa fixação',
    (item) => (item.profile?.fixation ?? 0) / 5,
    0.8,
  ],
  [
    /\b(trabalh\w*|escritorio|reuniao)\b/,
    'Trabalho',
    contextScore('trabalho'),
    0.65,
  ],
  [
    /\b(encontros?|romantic\w*|jantar|sedu\w*|sensual)\b/,
    'Encontros',
    contextScore('encontro'),
    0.8,
  ],
  [/\b(festa\w*|balada\w*)\b/, 'Festas', contextScore('festa'), 0.75],
  [
    /\b(formal|formais|casamento|gala|eventos?)\b/,
    'Eventos formais',
    contextScore('formal'),
    0.75,
  ],
  [
    /\b(dia a dia|diario|casual|todo dia)\b/,
    'Dia a dia',
    contextScore('casual'),
    0.75,
  ],
  [/\b(noites?|noturn\w*)\b/, 'Noite', contextScore('noite'), 0.75],
  [/\b(verao|calor|quentes?|praia)\b/, 'Calor', contextScore('quente'), 0.65],
  [/\b(inverno|frio)\b/, 'Frio', contextScore('frio'), 0.8],
  [/\b(primavera)\b/, 'Primavera', contextScore('primavera'), 0.8],
  [/\b(outono)\b/, 'Outono', contextScore('outono'), 0.85],
  [
    /\b(decants?|amostra\w*|experimentar)\b/,
    'Com decant',
    (item) => flag(item.variants.some(isDecant)),
    1,
  ],
];

const NEGATION =
  '\\b(?:sem ser|nao (?:seja|muito|tao)|nada|pouco|menos|sem)\\s+(?:muito |tao )?';

// Palavras que não ajudam a encontrar nada.
const STOP = new Set(
  'quero um uma uns umas perfume perfumes para pra de do da dos das com que e o a os as algo parecido parecida similar tipo no na em mais muito bem fragrancia fragrancias sem me eu ser ate por usar presente ele ela seja reais entre abaixo menos maximo como cheiro ou body works arabe arabes lembra'.split(
    ' ',
  ),
);

const money = (text: string) =>
  Number(text.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));

export type SearchResult = {
  items: Item[];
  /** O que a busca entendeu, para mostrar ao cliente. */
  understood: string[];
  /** `false`: nada atende a tudo; são os mais próximos. */
  exact: boolean;
  reasons: Record<string, string[]>;
};

function priceCriterion(text: string): [Criterion, string] | null {
  const price = (item: Item) => Number(mainVariant(item).price);
  const between =
    /entre\s*(?:r\$)?\s*(\d[\d.,]*)\s*e\s*(?:r\$)?\s*(\d[\d.,]*)/.exec(text);
  if (between) {
    const [low, high] = [money(between[1]), money(between[2])];
    return [
      {
        label: `De ${brl(low)} a ${brl(high)}`,
        weight: 0,
        min: 1,
        score: (item) => flag(price(item) >= low && price(item) <= high),
      },
      between[0],
    ];
  }
  const upTo =
    /(?:ate|abaixo de|menos de|no maximo|por)\s*(?:r\$)?\s*(\d{2}[\d.,]*)/.exec(
      text,
    );
  if (!upTo) return null;
  const limit = money(upTo[1]);
  return [
    {
      label: `Até ${brl(limit)}`,
      weight: 0,
      min: 1,
      score: (item) => flag(price(item) <= limit),
    },
    upTo[0],
  ];
}

function parse(query: string, items: Item[]): Criterion[] {
  let text = ` ${fold(query).replace(/[;!?"“”]/g, ' ')} `;
  const criteria: Criterion[] = [];

  const price = priceCriterion(text);
  if (price) {
    criteria.push(price[0]);
    text = text.replace(price[1], ' ');
  }
  text = text.replace(/[.,]/g, ' ');

  // Marca, antes das regras: "Bath & Body Works" não é body splash.
  const brands = [...new Set(items.flatMap((item) => item.brand ?? []))];
  for (const brand of brands.sort((a, b) => b.length - a.length)) {
    if (!text.includes(fold(brand))) continue;
    criteria.push({
      label: brand,
      weight: 3,
      min: 1,
      score: (item) => flag(item.brand === brand),
    });
    text = text.replace(fold(brand), ' ');
  }

  for (const [pattern, label, score, min] of RULES) {
    const negated = new RegExp(`${NEGATION}(?:${pattern.source})`);
    if (negated.test(text)) {
      criteria.push({
        label: `Pouco ${label.toLowerCase()}`,
        weight: 1.5,
        min: 0.4,
        // Sem ficha não dá para afirmar que é pouco.
        score: (item) => (item.profile ? 1 - score(item) : 0),
      });
      text = text.replace(negated, ' ');
    } else if (pattern.test(text)) {
      criteria.push({ label, weight: 2, min, score });
      text = text.replace(pattern, ' ');
    }
  }

  // O que sobrou: nome, referência olfativa liberada pela loja, nota ou acorde.
  for (const word of text.split(/\s+/)) {
    if (word.length < 3 || STOP.has(word) || /^\d/.test(word)) continue;
    const has = (value: string | null | undefined) =>
      !!value && fold(value).includes(word);
    const byName = (item: Item) =>
      flag(has(item.name) || has(item.line) || has(item.brand));
    const byReference = (item: Item) =>
      flag(
        !!item.profile?.references.some(
          (ref) => has(ref.name) || has(ref.brand),
        ),
      );
    const byNote = (item: Item) =>
      flag(
        allNotes(item.profile).some((note) => has(note.name)) ||
          !!item.profile?.accords.some((accord) => has(accord.name)),
      );
    const found = (
      [
        [byName, null, 3],
        [byReference, `Lembra ${word}`, 3],
        [byNote, `Com ${word}`, 2],
      ] as const
    ).find(([score]) => items.some((item) => score(item)));
    criteria.push(
      found
        ? { label: found[1], weight: found[2], min: 1, score: found[0] }
        : { label: null, weight: 1, min: 1, score: () => 0 },
    );
  }
  return criteria;
}

export function search(query: string, items: Item[]): SearchResult {
  const all = { items, understood: [], exact: true, reasons: {} };
  if (!query.trim()) return all;
  const criteria = parse(query, items);
  if (!criteria.length) return all;

  const weight = criteria.reduce((sum, c) => sum + c.weight, 0);
  const total = (item: Item) =>
    weight
      ? criteria.reduce((sum, c) => sum + c.weight * c.score(item), 0) / weight
      : 1;
  const meets = (item: Item) => (c: Criterion) => c.score(item) >= c.min;
  const byScore = (list: Item[]) =>
    list
      .map((item, index) => ({ item, index, score: total(item) }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(({ item }) => item);

  let found = items.filter((item) => criteria.every(meets(item)));
  const exact = found.length > 0;
  if (!exact)
    // Sem resultado exato: os mais próximos, sempre dentro do preço pedido.
    found = byScore(
      items.filter(
        (item) =>
          criteria.filter((c) => c.weight === 0).every(meets(item)) &&
          criteria.some((c) => c.weight > 0 && meets(item)(c)),
      ),
    ).slice(0, 4);

  return {
    items: byScore(found),
    understood: criteria.flatMap((c) => c.label ?? []),
    exact,
    reasons: Object.fromEntries(
      found.map((item) => [
        item.slug,
        criteria.flatMap((c) => (c.label && meets(item)(c) ? c.label : [])),
      ]),
    ),
  };
}
