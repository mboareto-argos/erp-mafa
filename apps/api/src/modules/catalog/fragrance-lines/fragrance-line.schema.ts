import { z } from 'zod';

export const createFragranceLineSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Informe o nome da linha.')
      .max(120, 'Nome muito longo.'),
  })
  .strict();

export type CreateFragranceLineDto = z.infer<typeof createFragranceLineSchema>;
