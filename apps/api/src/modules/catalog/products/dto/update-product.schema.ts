import { z } from 'zod';
import { barcodeSchema } from './create-product.schema';
import { productImageUrlSchema } from './product-image-url.schema';

// Endereço do produto no site: minúsculas sem acento, números e hífen.
export const slugSchema = z
  .string()
  .trim()
  .min(2, 'Endereço muito curto.')
  .max(120, 'Endereço muito longo.')
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    'Use só letras minúsculas sem acento, números e hífen (ex.: asad-lattafa-100ml).',
  );

// Campos cadastrais apenas — preço/custo nunca mudam por aqui (ver
// reprice-product.schema.ts): DS-FORM-004 exige histórico, não update.
export const updateProductSchema = z.object({
  sku: z.string().min(1, 'Informe o SKU.').max(60).optional(),
  name: z.string().min(1, 'Informe o nome do produto.').max(160).optional(),
  unit: z.string().min(1, 'Informe a unidade de medida.').max(20).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  brandId: z.string().uuid().nullable().optional(),
  minStock: z.number().nonnegative().nullable().optional(),
  // null remove o código de barras da variação.
  barcode: barcodeSchema.nullable().optional(),
  // Foto principal (BR §10.3). Só aceita arquivo do armazenamento do
  // próprio app — nunca uma URL arbitrária vinda do cliente. null remove.
  imageUrl: productImageUrlSchema.nullable().optional(),
  // Fase 2, PR-C (ADR-0009, item 2; ADR-0019, item 2): conteúdo comercial.
  // null limpa o campo.
  slug: slugSchema.nullable().optional(),
  shortDescription: z
    .string()
    .trim()
    .max(300, 'Descrição curta muito longa (máximo 300 caracteres).')
    .nullable()
    .optional(),
  longDescription: z
    .string()
    .trim()
    .max(5000, 'Descrição muito longa (máximo 5.000 caracteres).')
    .nullable()
    .optional(),
  gender: z
    .enum(['masculino', 'feminino', 'compartilhavel'], {
      message: 'Gênero inválido.',
    })
    .nullable()
    .optional(),
  arabicName: z.string().trim().max(160).nullable().optional(),
  fragranceLineId: z.string().uuid().nullable().optional(),
});

export type UpdateProductDto = z.infer<typeof updateProductSchema>;
