import { z } from 'zod';

const money = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Informe um valor com até duas casas decimais.');

// D17: pagamento recebido fora do ERP (Pix, por exemplo), registrado pela
// equipe até o gateway.
export const registerOrderPaymentSchema = z
  .object({
    paymentMethodId: z.string().uuid('Forma de pagamento inválida.'),
    amount: money,
    feeAmount: money.optional(),
    reference: z.string().trim().max(120).optional(),
  })
  .strict();
export type RegisterOrderPaymentDto = z.infer<
  typeof registerOrderPaymentSchema
>;

export const moveOrderSchema = z
  .object({ status: z.enum(['preparing', 'shipped', 'delivered']) })
  .strict();
export type MoveOrderDto = z.infer<typeof moveOrderSchema>;

export const cancelOrderSchema = z
  .object({
    reason: z.string().trim().min(3, 'Informe o motivo.').max(300),
    reference: z.string().trim().max(120).optional(),
  })
  .strict();
export type CancelOrderDto = z.infer<typeof cancelOrderSchema>;

export const ORDER_STATUSES = [
  'awaiting_payment',
  'paid',
  'payment_failed',
  'preparing',
  'shipped',
  'delivered',
  'cancelled',
] as const;

// Fase 3, PR-G: liga o item por encomenda ao item da compra que vai trazê-lo.
export const linkBackorderSchema = z
  .object({ purchaseItemId: z.string().uuid('Escolha uma compra.') })
  .strict();
export type LinkBackorderDto = z.infer<typeof linkBackorderSchema>;
