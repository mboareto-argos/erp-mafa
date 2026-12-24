import { luminance, mix } from '../color';
import {
  aura,
  axis,
  flatNotes,
  productType,
  TYPE_INFO,
  type Item,
} from './model';
import { noteColor, noteKind, type NoteKind } from './notes';

// Dados do palco (frasco, notas e rastro), já no formato que vai para o
// navegador. Só existe com ficha aprovada.
export type StageNote = {
  code: string;
  name: string;
  tip: string | null;
  kind: NoteKind;
  color: string;
};
export type StageProduct = {
  slug: string;
  name: string;
  brand: string | null;
  arabicName: string | null;
  image: Item['image'];
  tagline: string;
  aura: [string, string, string];
  /** Notas por fase; `flat`: a marca não separa as fases. */
  notes: [StageNote[], StageNote[], StageNote[]];
  flat: boolean;
  journey: (string | null)[];
  phases: [number, number, number];
  fresh: number;
  sweet: number;
  intense: number;
  projection: number;
};

export function stageProduct(item: Item): StageProduct | null {
  const { profile } = item;
  if (!profile) return null;
  const notes = (list: typeof profile.notes.saida) =>
    list.map((note) => ({
      code: note.code,
      name: note.name,
      tip: note.description,
      kind: noteKind(note.code),
      color: noteColor(note.color),
    }));
  const { journey } = profile.editorial;
  return {
    slug: item.slug,
    name: item.name,
    brand: item.brand,
    arabicName: item.arabicName,
    image: item.image,
    tagline: profile.editorial.tagline ?? item.shortDescription,
    aura: aura(profile),
    notes: [
      notes(profile.notes.saida),
      notes(profile.notes.coracao),
      notes(profile.notes.fundo),
    ],
    flat: flatNotes(profile),
    journey: [journey.top, journey.heart, journey.base],
    phases: TYPE_INFO[productType(item)].phases,
    fresh: axis(profile, 'fresco') ?? 5,
    sweet: axis(profile, 'doce') ?? 5,
    intense: axis(profile, 'intenso') ?? 5,
    projection: profile.projection ?? 3,
  };
}

export const PHASES = [
  { name: 'Saída', title: 'Primeiras impressões' },
  { name: 'Coração', title: 'O desenvolvimento' },
  { name: 'Fundo', title: 'A assinatura que permanece' },
] as const;

/** O arco vai de 0 a 100: saída até 20, coração até 60, fundo até o fim. */
export const phaseAt = (t: number) => (t < 20 ? 0 : t < 60 ? 1 : 2);

function clock(minutes: number) {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const quarter = Math.floor((minutes % 60) / 15) * 15;
  return `${Math.floor(minutes / 60)} h${quarter ? ` ${quarter}` : ''}`;
}

export function timeAt(t: number, [top, heart, base]: StageProduct['phases']) {
  if (t < 20) return clock((top * t) / 20);
  if (t < 60) return clock(top + ((heart - top) * (t - 20)) / 40);
  return clock(heart + ((base - heart) * (t - 60)) / 40);
}

export const phaseTimes = ([top, heart]: StageProduct['phases']) => [
  `0 a ${clock(top)}`,
  `${clock(top)} a ${clock(heart)}`,
  `${clock(heart)} em diante`,
];

// Leitura do rastro: frescor dá a altura, projeção dá o alcance, doçura e
// intensidade dão a densidade. Com as horas a nuvem baixa, encolhe e adensa.
const BY_PHASE = [
  { rise: 1.25, spread: 1, density: 0.85 },
  { rise: 1, spread: 1.08, density: 1 },
  { rise: 0.62, spread: 0.78, density: 1.12 },
];

export type TrailInput = Pick<
  StageProduct,
  'fresh' | 'sweet' | 'intense' | 'projection' | 'aura'
>;

export function readTrail(product: TrailInput, phase: number) {
  const by = BY_PHASE[phase];
  const reach = (product.projection - 1) / 4;
  const rise = (0.12 + (product.fresh / 10) * 0.32) * by.rise;
  const spread = (0.1 + reach * 0.3) * by.spread;
  const density = Math.min(
    1,
    ((product.sweet * 0.6 + product.intense * 0.4) / 10) * by.density,
  );
  const level = (value: number) => Math.max(1, Math.min(5, Math.round(value)));
  return {
    rise,
    spread,
    density,
    levels: [
      { label: 'Sobe', value: level(1 + ((rise - 0.07) / 0.48) * 4) },
      { label: 'Espalha', value: level(1 + ((spread - 0.07) / 0.36) * 4) },
      { label: 'Densidade', value: level(1 + density * 4) },
    ],
  };
}

export type TrailConfig = {
  speed: number;
  rise: number;
  sag: number;
  spread: number;
  size: number;
  alpha: number;
  wobble: number;
  colors: [string, string, string];
};

const lift = (color: string, to = '#ffd9a0') =>
  mix(color, to, Math.max(0.15, Math.min(0.7, (190 - luminance(color)) / 200)));

export function trailConfig(product: TrailInput, phase: number): TrailConfig {
  const { rise, spread, density } = readTrail(product, phase);
  const color = product.aura[phase];
  return {
    speed: 0.0016 + (product.fresh / 10) * 0.0038,
    rise,
    sag: 0.02,
    spread,
    size: 90 + density * 90,
    alpha: 0.13 + density * 0.09,
    wobble: 0.5,
    colors: [
      lift(color),
      lift(color, '#fff0d8'),
      lift(product.aura[(phase + 1) % 3]),
    ],
  };
}
