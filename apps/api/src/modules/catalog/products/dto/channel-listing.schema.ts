import { z } from 'zod';

export const productListingSchema = z
  .object({
    published: z.boolean(),
    featured: z.boolean().optional(),
    position: z.number().int().min(0).max(100000).nullable().optional(),
  })
  .strict();

export const variantListingSchema = z
  .object({ published: z.boolean() })
  .strict();

export type ProductListingDto = z.infer<typeof productListingSchema>;
export type VariantListingDto = z.infer<typeof variantListingSchema>;
