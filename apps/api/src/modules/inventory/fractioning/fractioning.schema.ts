import { z } from 'zod';

const id = (message: string) => z.string().uuid(message);

export const openBottleSchema = z
  .object({ productVariantId: id('Frasco inválido.') })
  .strict();

// D5: a perda é informada a cada operação (zero quando não houve). Com
// quantidade zero, a operação só registra perda (ex.: descartar o resto).
export const fractionSchema = z
  .object({
    decantVariantId: id('Decant inválido.').nullable().optional(),
    quantity: z
      .number()
      .int('Use um número inteiro de decants.')
      .min(0)
      .max(1000),
    lossMl: z.number().min(0, 'A perda não pode ser negativa.').max(10000),
    lossReason: z
      .string()
      .trim()
      .max(200)
      .transform((value) => value || null)
      .nullable()
      .optional(),
    // D5: frasquinho e embalagem entram no custo só quando cadastrados: cada
    // item é baixado do estoque, um por decant.
    packagingVariantIds: z.array(id('Embalagem inválida.')).max(5).default([]),
  })
  .strict()
  .refine((dto) => dto.quantity > 0 || dto.lossMl > 0, {
    message: 'Informe os decants ou a perda.',
    path: ['quantity'],
  })
  .refine((dto) => dto.quantity === 0 || dto.decantVariantId, {
    message: 'Escolha a variação de decant.',
    path: ['decantVariantId'],
  })
  .refine((dto) => dto.lossMl === 0 || dto.lossReason, {
    message: 'Informe o motivo da perda.',
    path: ['lossReason'],
  });

export const reverseSchema = z
  .object({
    quantity: z.number().int('Use um número inteiro.').min(1).max(1000),
  })
  .strict();

export type OpenBottleDto = z.infer<typeof openBottleSchema>;
export type FractionDto = z.infer<typeof fractionSchema>;
export type ReverseDto = z.infer<typeof reverseSchema>;
