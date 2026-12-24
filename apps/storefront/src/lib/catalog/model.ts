import type {
  StorefrontOlfactoryProfile,
  StorefrontProductSummary,
} from '@erp-mafa/storefront-contracts';

export type Variant = StorefrontProductSummary['variants'][number];
export type Profile = StorefrontOlfactoryProfile;
export type Item = StorefrontProductSummary & { profile: Profile | null };

export const PRODUCT_TYPES = ['perfume', 'splash', 'spray', 'locao'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const TYPE_INFO: Record<
  ProductType,
  {
    label: string;
    plural: string;
    description: string;
    /** Fim da saída, do coração e do arco, em minutos. */
    phases: [number, number, number];
  }
> = {
  perfume: {
    label: 'Perfume',
    plural: 'Perfumes',
    description: 'A forma mais concentrada e duradoura da fragrância.',
    phases: [20, 180, 480],
  },
  splash: {
    label: 'Body splash',
    plural: 'Body splashes',
    description:
      'Névoa leve para corpo e cabelo. Refresca, perfuma por algumas horas e foi feita para reaplicar.',
    phases: [15, 60, 180],
  },
  spray: {
    label: 'Perfumed spray',
    plural: 'Perfumed sprays',
    description:
      'Spray corporal perfumado, mais leve que o perfume. Bom para o dia a dia e para reforçar.',
    phases: [15, 90, 240],
  },
  locao: {
    label: 'Loção',
    plural: 'Loções',
    description:
      'Hidrata a pele e deixa um perfume suave. Ajuda o perfume a durar mais quando usada antes dele.',
    phases: [15, 60, 240],
  },
};

export const GENDER_LABEL = {
  masculino: 'Masculino',
  feminino: 'Feminino',
  compartilhavel: 'Compartilhável',
} as const;

export const VARIANT_LABEL = {
  frasco: 'Frasco',
  decant: 'Decant',
  splash: 'Body splash',
  spray: 'Perfumed spray',
  locao: 'Loção',
} as const;

export const FIXATION = [
  '',
  'Curta',
  'Moderada',
  'Boa',
  'Longa',
  'Muito longa',
];
// O ERP guarda a projeção de 1 a 5; o protótipo usava até 4.
export const PROJECTION = [
  '',
  'Íntima',
  'Próxima',
  'Presente',
  'Ampla',
  'Muito ampla',
];
export const PROJECTION_TIP = [
  '',
  'Só quem abraça percebe',
  'Percebida numa conversa de perto',
  'Percebida por quem divide a mesa',
  'Percebida ao entrar no ambiente',
  'Percebida antes mesmo de você chegar',
];

export const brl = (value: string | number) =>
  Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const volume = (variant: Pick<Variant, 'volumeMl'>) =>
  variant.volumeMl
    ? `${Number(variant.volumeMl).toLocaleString('pt-BR')} ml`
    : null;

/** O que o produto é, visto pelas suas variações. */
export function productType(item: Pick<Item, 'variants'>): ProductType {
  const types = item.variants.map((variant) => variant.type);
  for (const type of ['splash', 'spray', 'locao'] as const)
    if (types.includes(type)) return type;
  return 'perfume';
}

export const isDecant = (variant: Variant) => variant.type === 'decant';

/** Variação que representa o produto: a principal disponível, nunca o decant
 * quando existe outra. */
export function mainVariant(item: Pick<Item, 'variants'>): Variant {
  const full = item.variants.filter((variant) => !isDecant(variant));
  const pool = full.length ? full : item.variants;
  return (
    pool.find((variant) => variant.availability !== 'unavailable') ?? pool[0]
  );
}

export const axis = (profile: Profile | null, code: string) =>
  profile?.axes.find((entry) => entry.code === code)?.value ?? null;

export const context = (profile: Profile | null, code: string) =>
  profile?.contexts.find((entry) => entry.code === code)?.score ?? null;

export const allNotes = (profile: Profile | null) =>
  profile
    ? [...profile.notes.saida, ...profile.notes.coracao, ...profile.notes.fundo]
    : [];

/** A marca não separa saída, coração e fundo: a curadoria usa um grupo só. */
export const flatNotes = (profile: Profile) =>
  Object.values(profile.notes).filter((layer) => layer.length > 0).length === 1;

const DEFAULT_AURA = ['#b08a4a', '#7a5a2e', '#c49a28'] as const;
const HEX = /^#[0-9a-f]{6}$/i;

/** Três cores da fragrância, sempre em formato que o CSS e o canvas aceitam. */
export function aura(profile: Profile | null): [string, string, string] {
  const colors = profile?.editorial.auraColors ?? [];
  const pick = (index: number) =>
    HEX.test(colors[index] ?? '') ? colors[index] : DEFAULT_AURA[index];
  return [pick(0), pick(1), pick(2)];
}

export const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const businessDays = (delivery: {
  minBusinessDays: number;
  maxBusinessDays: number;
}) =>
  delivery.minBusinessDays === delivery.maxBusinessDays
    ? `${delivery.maxBusinessDays} ${delivery.maxBusinessDays === 1 ? 'dia útil' : 'dias úteis'}`
    : `${delivery.minBusinessDays} a ${delivery.maxBusinessDays} dias úteis`;
