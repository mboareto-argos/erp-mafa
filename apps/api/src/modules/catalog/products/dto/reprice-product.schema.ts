import { z } from 'zod';

// BR §10.3 regras 8-9: preço/custo nunca são editados diretamente — toda
// mudança gera um novo ProductPrice, com motivo obrigatório (origem
// registrada) para auditoria.
export const repriceProductSchema = z
  .object({
    salePrice: z.number().positive('Informe um preço de venda válido.'),
    reason: z.string().min(1, 'Informe o motivo da reprecificação.').max(500),
    // Fase 2: obrigatória quando o produto tem mais de uma variação ativa.
    productVariantId: z.string().uuid().optional(),
    // ADR-0018: sem canal, muda o preço da loja (vale para todos os canais);
    // `site` cria ou muda o preço próprio do site.
    channel: z.enum(['site']).optional(),
  })
  .strict();

export type RepriceProductDto = z.infer<typeof repriceProductSchema>;
