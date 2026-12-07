// Fase 2, PR-D (ADR-0009, itens 5 e 6; ADR-0019, itens 1 e 4): tipos e
// rótulos da ficha olfativa e das listas da curadoria.

export type TermKind =
  'family' | 'sensation' | 'context' | 'axis' | 'accord' | 'note';

export type ContextGroup = 'clima' | 'estacao' | 'ocasiao' | 'periodo';
export type NoteLayer = 'saida' | 'coracao' | 'fundo';
export type ProfileStatus = 'em_revisao' | 'aprovada';
export type ReferenceType =
  | 'inspiracao_documentada'
  | 'similaridade_validada'
  | 'caracteristicas_compartilhadas';
export type ProfileGap =
  | 'family'
  | 'fixation'
  | 'projection'
  | 'axes'
  | 'contexts'
  | 'sensations'
  | 'notes';

export type OlfactoryTerm = {
  id: string;
  kind: TermKind;
  code: string;
  name: string;
  description: string | null;
  groupCode: ContextGroup | null;
  color: string | null;
  position: number;
  active: boolean;
};

export type EditorialField =
  | 'tagline'
  | 'story'
  | 'persona'
  | 'journeyTop'
  | 'journeyHeart'
  | 'journeyBase'
  | 'ifFabric'
  | 'ifHour'
  | 'ifPlace'
  | 'ifSound';

export type ProfileReference = {
  type: ReferenceType | '';
  name: string;
  brand: string | null;
  comment: string | null;
};

export type ProfileForm = {
  familyId: string | null;
  fixation: number | null;
  projection: number | null;
  notesUndisclosed: boolean;
  auraColors: string[];
  notes: { termId: string; layer: NoteLayer }[];
  accords: { termId: string; weight: number }[];
  axes: { termId: string; value: number }[];
  contexts: { termId: string; score: number }[];
  sensations: string[];
  references: ProfileReference[];
} & Record<EditorialField, string | null>;

export type OlfactoryProfile = ProfileForm & {
  status: ProfileStatus;
  reviewedAt: string | null;
  updatedAt: string;
  missing: ProfileGap[];
};

export const TERM_KIND_LABEL: Record<TermKind, string> = {
  family: 'Famílias',
  sensation: 'Sensações',
  context: 'Contextos de uso',
  axis: 'Eixos do DNA',
  accord: 'Acordes',
  note: 'Notas',
};

export const CONTEXT_GROUP_LABEL: Record<ContextGroup, string> = {
  clima: 'Clima',
  estacao: 'Estação',
  ocasiao: 'Ocasião',
  periodo: 'Período',
};

export const LAYER_LABEL: Record<NoteLayer, string> = {
  saida: 'Saída',
  coracao: 'Coração',
  fundo: 'Fundo',
};

export const STATUS_LABEL: Record<ProfileStatus, string> = {
  em_revisao: 'Em revisão',
  aprovada: 'Aprovada',
};

// ADR-0009, item 6: o site muda o texto conforme o tipo e nunca afirma
// equivalência.
export const REFERENCE_TYPE_LABEL: Record<ReferenceType, string> = {
  inspiracao_documentada: 'Inspiração declarada pela marca',
  similaridade_validada: 'Semelhança conferida pela curadoria',
  caracteristicas_compartilhadas: 'Características em comum',
};

export const PROFILE_GAP_LABEL: Record<ProfileGap, string> = {
  family: 'família',
  fixation: 'fixação',
  projection: 'projeção',
  axes: 'todos os eixos do DNA',
  contexts: 'todos os contextos de uso',
  sensations: 'uma sensação',
  notes: 'as notas',
};

// Escalas do protótipo (ADR-0019, item 4).
export const FIXATION_LABEL = [
  'Curta',
  'Moderada',
  'Boa',
  'Longa',
  'Muito longa',
];
export const PROJECTION_LABEL = [
  'Íntima',
  'Próxima',
  'Presente',
  'Ampla',
  'Muito ampla',
];

export const EDITORIAL_FIELDS: {
  field: EditorialField;
  label: string;
  max: number;
  multiline?: boolean;
}[] = [
  { field: 'tagline', label: 'Frase de impacto', max: 160 },
  { field: 'story', label: 'História', max: 1000, multiline: true },
  { field: 'persona', label: 'Para quem é', max: 200 },
  { field: 'journeyTop', label: 'Jornada: saída', max: 300 },
  { field: 'journeyHeart', label: 'Jornada: coração', max: 300 },
  { field: 'journeyBase', label: 'Jornada: fundo', max: 300 },
  { field: 'ifFabric', label: 'Se fosse um tecido', max: 80 },
  { field: 'ifHour', label: 'Se fosse uma hora', max: 80 },
  { field: 'ifPlace', label: 'Se fosse um lugar', max: 120 },
  { field: 'ifSound', label: 'Se fosse um som', max: 80 },
];

const EDITORIAL_EMPTY = Object.fromEntries(
  EDITORIAL_FIELDS.map(({ field }) => [field, null]),
) as Record<EditorialField, string | null>;

// Notas e acordes em ordem alfabética; as demais listas na ordem da
// curadoria (é a ordem que o site mostra).
export function termsByKind(terms: OlfactoryTerm[], kind: TermKind) {
  const alphabetical = kind === 'note' || kind === 'accord';
  return terms
    .filter((term) => term.kind === kind)
    .sort((a, b) =>
      alphabetical
        ? a.name.localeCompare(b.name, 'pt-BR')
        : a.position - b.position || a.name.localeCompare(b.name, 'pt-BR'),
    );
}

// Formulário da ficha: começa da ficha salva ou vazio. Eixo ou contexto sem
// valor fica fora do formulário até a curadoria mexer no controle.
export function profileForm(profile: OlfactoryProfile | null): ProfileForm {
  if (!profile)
    return {
      familyId: null,
      fixation: null,
      projection: null,
      notesUndisclosed: false,
      auraColors: [],
      notes: [],
      accords: [],
      axes: [],
      contexts: [],
      sensations: [],
      references: [],
      ...EDITORIAL_EMPTY,
    };
  return {
    familyId: profile.familyId,
    fixation: profile.fixation,
    projection: profile.projection,
    notesUndisclosed: profile.notesUndisclosed,
    auraColors: profile.auraColors,
    notes: profile.notes,
    accords: profile.accords,
    axes: profile.axes,
    contexts: profile.contexts,
    sensations: profile.sensations,
    references: profile.references,
    ...Object.fromEntries(
      EDITORIAL_FIELDS.map(({ field }) => [field, profile[field] ?? null]),
    ),
  } as ProfileForm;
}

// Corpo do PUT: textos vazios viram nulo e referências sem nome saem. A
// referência sem tipo segue para a API, que a recusa (ADR-0009, item 6).
export function toPayload(form: ProfileForm) {
  const clean = (value: string | null) => value?.trim() || null;
  return {
    ...form,
    ...Object.fromEntries(
      EDITORIAL_FIELDS.map(({ field }) => [field, clean(form[field])]),
    ),
    references: form.references
      .filter((reference) => reference.name.trim())
      .map((reference) => ({
        type: reference.type || undefined,
        name: reference.name.trim(),
        brand: clean(reference.brand),
        comment: clean(reference.comment),
      })),
  };
}

// Notas de uma camada, na ordem salva.
export function notesOf(form: Pick<ProfileForm, 'notes'>, layer: NoteLayer) {
  return form.notes.filter((note) => note.layer === layer);
}
