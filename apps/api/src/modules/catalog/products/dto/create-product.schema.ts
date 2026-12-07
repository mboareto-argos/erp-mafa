import { z } from 'zod';

export const barcodeSchema = z
  .string()
  .trim()
  .min(1, 'Informe o código de barras.')
  .max(128, 'Código de barras muito longo.');

export const variantTypeSchema = z.enum(
  ['frasco', 'decant', 'splash', 'spray', 'locao'],
  { message: 'Tipo de variação inválido.' },
);

export const volumeMlSchema = z
  .number()
  .positive('Informe o volume em ml.')
  .max(10000, 'Volume muito alto.');

export const createProductSchema = z
  .object({
    sku: z.string().min(1, 'Informe o SKU.').max(60),
    name: z.string().min(1, 'Informe o nome do produto.').max(160),
    unit: z.string().min(1, 'Informe a unidade de medida.').max(20),
    categoryId: z.string().uuid().optional(),
    brandId: z.string().uuid().optional(),
    // Estoque minimo (§10.3) — usado pelo alerta de estoque baixo do
    // Inventory (RN 10.7.8).
    minStock: z.number().nonnegative().optional(),
    salePrice: z.number().nonnegative().optional(),
    // BR §10.3: código de barras (EAN/UPC ou conteúdo do QR) da variação.
    barcode: barcodeSchema.optional(),
    // Fase 2 (ADR-0019): atributos da primeira variação. Opcionais aqui para
    // não quebrar o cadastro simples; obrigatórios ao criar outra variação.
    variantType: variantTypeSchema.optional(),
    volumeMl: volumeMlSchema.optional(),
  })
  .strict();

export type CreateProductDto = z.infer<typeof createProductSchema>;
