import { z } from 'zod';

export const TERM_KINDS = [
  'family',
  'sensation',
  'context',
  'axis',
  'accord',
  'note',
] as const;

export const CONTEXT_GROUPS = [
  'clima',
  'estacao',
  'ocasiao',
  'periodo',
] as const;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use até ${max} caracteres.`)
    .transform((value) => value || null)
    .nullable()
    .optional();

const color = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/, 'Use uma cor no formato #rrggbb.');

export const termKindSchema = z.enum(TERM_KINDS);

export const createTermSchema = z
  .object({
    kind: termKindSchema,
    name: z
      .string()
      .trim()
      .min(1, 'Informe o nome.')
      .max(80, 'Use até 80 caracteres.'),
    description: text(300),
    groupCode: z.enum(CONTEXT_GROUPS).nullable().optional(),
    color: color.nullable().optional(),
  })
  .strict();

export const updateTermSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Informe o nome.')
      .max(80, 'Use até 80 caracteres.')
      .optional(),
    description: text(300),
    groupCode: z.enum(CONTEXT_GROUPS).nullable().optional(),
    color: color.nullable().optional(),
    position: z.number().int().min(0).max(10000).optional(),
    active: z.boolean().optional(),
  })
  .strict();

const id = z.string().uuid('Termo inválido.');

// Ficha inteira, gravada de uma vez (substitui notas, acordes, eixos,
// contextos, sensações e referências). A ordem das listas é a ordem salva.
export const saveProfileSchema = z
  .object({
    familyId: id.nullable(),
    fixation: z.number().int().min(1).max(5).nullable(),
    projection: z.number().int().min(1).max(5).nullable(),
    notesUndisclosed: z.boolean(),
    tagline: text(160),
    story: text(1000),
    persona: text(200),
    journeyTop: text(300),
    journeyHeart: text(300),
    journeyBase: text(300),
    ifFabric: text(80),
    ifHour: text(80),
    ifPlace: text(120),
    ifSound: text(80),
    auraColors: z.array(color).max(3, 'Use até 3 cores.'),
    notes: z
      .array(
        z.object({
          termId: id,
          layer: z.enum(['saida', 'coracao', 'fundo']),
        }),
      )
      .max(40),
    accords: z
      .array(z.object({ termId: id, weight: z.number().int().min(0).max(100) }))
      .max(12),
    axes: z
      .array(z.object({ termId: id, value: z.number().int().min(0).max(10) }))
      .max(20),
    contexts: z
      .array(z.object({ termId: id, score: z.number().int().min(0).max(100) }))
      .max(30),
    sensations: z.array(id).max(8),
    references: z
      .array(
        z
          .object({
            // ADR-0009, item 6: o tipo é obrigatório.
            type: z.enum(
              [
                'inspiracao_documentada',
                'similaridade_validada',
                'caracteristicas_compartilhadas',
              ],
              { message: 'Escolha o tipo da referência.' },
            ),
            name: z.string().trim().min(1, 'Informe o perfume.').max(120),
            brand: text(80),
            comment: text(300),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();

export type CreateTermDto = z.infer<typeof createTermSchema>;
export type UpdateTermDto = z.infer<typeof updateTermSchema>;
export type SaveProfileDto = z.infer<typeof saveProfileSchema>;
