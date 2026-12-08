import { z } from 'zod';
import {
  barcodeSchema,
  variantTypeSchema,
  volumeMlSchema,
} from './create-product.schema';

// Fase 2 (ADR-0009, item 3; ADR-0019, D4): variação gerenciável. Tipo e volume
// são obrigatórios. O custo nunca é informado (DS-FORM-004): começa em zero e
// vem dos recebimentos ou do fracionamento.
export const createVariantSchema = z
  .object({
    skuVariant: z.string().trim().min(1, 'Informe o SKU da variação.').max(60),
    type: variantTypeSchema,
    volumeMl: volumeMlSchema,
    barcode: barcodeSchema.optional(),
    salePrice: z
      .number()
      .positive('Informe um preço de venda válido.')
      .optional(),
  })
  .strict();

export type CreateVariantDto = z.infer<typeof createVariantSchema>;

export const updateVariantSchema = z
  .object({
    skuVariant: z
      .string()
      .trim()
      .min(1, 'Informe o SKU da variação.')
      .max(60)
      .optional(),
    type: variantTypeSchema.optional(),
    volumeMl: volumeMlSchema.optional(),
    // null remove o código de barras.
    barcode: barcodeSchema.nullable().optional(),
    // Fase 3, PR-D (ADR-0022, item 4): sem saldo livre, o site vende por
    // encomenda.
    acceptsBackorder: z.boolean().optional(),
  })
  .strict();

export type UpdateVariantDto = z.infer<typeof updateVariantSchema>;
