import type { Item, Profile, Variant } from '@/lib/catalog/model';

const named = (name: string) => ({
  code: name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '_'),
  name,
});

export const variant = (data: Partial<Variant> = {}): Variant => ({
  id: '00000000-0000-4000-8000-000000000001',
  sku: 'SKU-1',
  type: 'frasco',
  volumeMl: '100',
  price: '200',
  referencePrice: null,
  promotionEndsAt: null,
  availability: 'available',
  delivery: { minBusinessDays: 1, maxBusinessDays: 3 },
  maxPerOrder: 3,
  ...data,
});

export function profile(data: {
  axes?: Record<string, number>;
  contexts?: Record<string, number>;
  accords?: string[];
  notes?: string[];
  references?: { name: string; brand: string }[];
  fixation?: number;
  projection?: number;
}): Profile {
  const GROUP: Record<string, string> = {
    encontro: 'ocasiao',
    trabalho: 'ocasiao',
    noite: 'periodo',
    verao: 'estacao',
    quente: 'clima',
  };
  return {
    family: null,
    accords: (data.accords ?? []).map((name) => ({
      ...named(name),
      weight: 80,
    })),
    notes: {
      saida: (data.notes ?? []).map((name) => ({
        ...named(name),
        description: null,
        color: null,
      })),
      coracao: [],
      fundo: [],
    },
    notesUndisclosed: false,
    axes: Object.entries(data.axes ?? {}).map(([code, value]) => ({
      code,
      name: code,
      description: null,
      value,
    })),
    contexts: Object.entries(data.contexts ?? {}).map(([code, score]) => ({
      code,
      name: code,
      group: GROUP[code] ?? null,
      score,
    })),
    sensations: [],
    fixation: data.fixation ?? null,
    projection: data.projection ?? null,
    auraColors: [],
    references: (data.references ?? []).map((reference) => ({
      ...reference,
      type: 'similaridade_validada' as const,
      comment: null,
    })),
    editorial: {
      tagline: null,
      story: null,
      persona: null,
      journey: { top: null, heart: null, base: null },
      ifItWere: { fabric: null, hour: null, place: null, sound: null },
    },
  } as unknown as Profile;
}

export const item = (slug: string, data: Partial<Item> = {}): Item => ({
  slug,
  name: slug,
  arabicName: null,
  brand: 'Lattafa',
  line: null,
  gender: 'compartilhavel',
  shortDescription: `Sobre ${slug}`,
  featured: false,
  image: null,
  family: null,
  variants: [variant()],
  profile: null,
  ...data,
});
