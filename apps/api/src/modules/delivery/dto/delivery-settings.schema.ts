import { z } from 'zod';

const cep = z
  .string()
  .transform((value) => value.replace(/\D/g, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'Informe um CEP com 8 dígitos.'));

const areaSchema = z
  .object({
    city: z.string().trim().min(1, 'Informe a cidade.').max(80),
    state: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'Informe a UF com 2 letras.'),
    cepStart: cep,
    cepEnd: cep,
  })
  .strict()
  .refine((area) => area.cepStart <= area.cepEnd, {
    message: 'O CEP inicial precisa ser menor ou igual ao final.',
    path: ['cepEnd'],
  });

// Fase 3, PR-B (ADR-0011): prazo em dias úteis, custo logístico estimado
// (dinheiro como texto decimal, nunca float, TA-DOMAIN-001) e a lista
// completa de faixas de CEP atendidas, que substitui a anterior.
export const deliverySettingsSchema = z
  .object({
    minDays: z.number().int().min(1).max(60),
    maxDays: z.number().int().min(1).max(90),
    logisticsCost: z
      .string()
      .trim()
      .transform((value) => value.replace(',', '.'))
      .pipe(
        z
          .string()
          .regex(
            /^\d{1,6}(\.\d{1,2})?$/,
            'Informe um custo válido, como 15,00.',
          ),
      ),
    areas: z.array(areaSchema).max(200),
    // Fase 3, PR-D (D13, D14): validade da reserva do pedido não pago e
    // limite por variação em cada pedido. Ausentes, ficam como estão.
    reservationMinutes: z.number().int().min(5).max(1440).optional(),
    maxPerOrder: z.number().int().min(1).max(99).optional(),
  })
  .strict()
  .refine((dto) => dto.maxDays >= dto.minDays, {
    message: 'O prazo máximo precisa ser maior ou igual ao mínimo.',
    path: ['maxDays'],
  })
  .superRefine((dto, ctx) => {
    const sorted = [...dto.areas].sort((a, b) =>
      a.cepStart.localeCompare(b.cepStart),
    );
    for (let i = 1; i < sorted.length; i += 1)
      if (sorted[i].cepStart <= sorted[i - 1].cepEnd) {
        ctx.addIssue({
          code: 'custom',
          path: ['areas'],
          message: `As faixas de ${sorted[i - 1].city} e ${sorted[i].city} se sobrepõem.`,
        });
        return;
      }
  });

export type DeliverySettingsDto = z.infer<typeof deliverySettingsSchema>;
