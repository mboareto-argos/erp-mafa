import { z } from 'zod';
import { productImageUrlSchema } from './product-image-url.schema';

export const imageRoleSchema = z.enum(
  ['frasco', 'ambiente_claro', 'ambiente_escuro'],
  { message: 'Papel da foto inválido.' },
);

const altTextSchema = z
  .string()
  .trim()
  .max(200, 'Texto alternativo muito longo.');

export const addImageSchema = z
  .object({
    url: productImageUrlSchema,
    role: imageRoleSchema,
    altText: altTextSchema.optional(),
  })
  .strict();

export const updateImageSchema = z
  .object({
    role: imageRoleSchema.optional(),
    altText: altTextSchema.nullable().optional(),
  })
  .strict();

export const reorderImagesSchema = z
  .object({ imageIds: z.array(z.string().uuid()).min(1).max(10) })
  .strict();

export type AddImageDto = z.infer<typeof addImageSchema>;
export type UpdateImageDto = z.infer<typeof updateImageSchema>;
export type ReorderImagesDto = z.infer<typeof reorderImagesSchema>;
