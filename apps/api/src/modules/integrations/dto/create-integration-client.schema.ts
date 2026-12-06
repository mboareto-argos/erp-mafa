import { z } from 'zod';
import { STOREFRONT_SCOPES } from '@erp-mafa/storefront-contracts';

export const createIntegrationClientSchema = z.object({
  name: z.string().trim().min(2, 'Informe um nome.').max(80),
  channel: z.literal('site').default('site'),
  scopes: z
    .array(z.enum(STOREFRONT_SCOPES))
    .min(1, 'Escolha pelo menos um escopo.')
    .transform((scopes) => [...new Set(scopes)]),
});
export type CreateIntegrationClientDto = z.infer<
  typeof createIntegrationClientSchema
>;
