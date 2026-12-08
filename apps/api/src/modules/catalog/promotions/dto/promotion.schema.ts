import { z } from 'zod';

// Fase 3, PR-C (ADR-0018, item 2): promoção do site por variação, com início
// e fim obrigatórios. Dinheiro como texto decimal (TA-DOMAIN-001).
export const createPromotionSchema = z
  .object({
    productVariantId: z.string().uuid('Escolha a variação.'),
    promoPrice: z
      .string()
      .trim()
      .transform((value) => value.replace(',', '.'))
      .pipe(
        z
          .string()
          .regex(/^\d{1,8}(\.\d{1,2})?$/, 'Informe um preço válido.')
          .refine(
            (value) => Number(value) > 0,
            'Informe um preço maior que zero.',
          ),
      ),
    startsAt: z.coerce.date({ message: 'Informe o início.' }),
    endsAt: z.coerce.date({ message: 'Informe o fim.' }),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine((dto) => dto.endsAt > dto.startsAt, {
    message: 'O fim precisa ser depois do início.',
    path: ['endsAt'],
  });

export type CreatePromotionDto = z.infer<typeof createPromotionSchema>;
