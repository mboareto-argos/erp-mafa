import { z } from 'zod';
import {
  GIFT_MESSAGE_MAX_LENGTH,
  type StorefrontOrderStatus,
} from '@erp-mafa/storefront-contracts';

// Regras do pedido usadas no navegador e no servidor.

/** Item como o site o guarda: o que foi comprado e por quanto. */
export const orderItemSchema = z.object({
  variantId: z.string(),
  slug: z.string(),
  name: z.string(),
  detail: z.string().nullable(),
  quantity: z.number().int(),
  unitPrice: z.string(),
});
export type OrderItem = z.infer<typeof orderItemSchema>;

export const digits = (value: string) => value.replace(/\D/g, '');

export function validCpf(value: string) {
  const cpf = digits(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  return [9, 10].every((length) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (length + 1 - i);
    return ((sum * 10) % 11) % 10 === Number(cpf[length]);
  });
}

const filled = (message: string, max: number) =>
  z.string().trim().min(1, message).max(max, 'Texto longo demais.');
const atLeast2 = (message: string, max: number) =>
  z.string().trim().min(2, message).max(max, 'Texto longo demais.');

export const customerSchema = z.object({
  name: z
    .string()
    .trim()
    .max(120, 'Texto longo demais.')
    .regex(/^\S+\s+\S+/, 'Informe nome e sobrenome.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200, 'E-mail longo demais.')
    .email('Confira o e-mail: falta algo como nome@provedor.com.'),
  whatsapp: z
    .string()
    .transform(digits)
    .pipe(z.string().regex(/^\d{10,11}$/, 'Informe o WhatsApp com DDD.')),
  cpf: z
    .string()
    .transform(digits)
    .refine((value) => !value || validCpf(value), 'Confira o CPF.'),
});

export const addressSchema = z.object({
  cep: z
    .string()
    .transform(digits)
    .pipe(z.string().regex(/^\d{8}$/, 'Digite o CEP com 8 números.')),
  street: atLeast2('Informe a rua.', 200),
  number: filled('Informe o número ou s/n.', 20),
  complement: z.string().trim().max(100, 'Texto longo demais.'),
  district: atLeast2('Informe o bairro.', 100),
  city: atLeast2('Informe a cidade.', 100),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Informe a sigla do estado, como SP.'),
});

export const cartLineSchema = z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
});

export const checkoutSchema = z.object({
  /** Uma por tentativa de compra: repetir o envio não cria outro pedido. */
  attempt: z.string().uuid(),
  lines: z
    .array(
      cartLineSchema.extend({
        /** Preço que o cliente viu. O ERP recusa se ele mudou. */
        price: z.string().regex(/^\d+(\.\d{1,2})?$/),
      }),
    )
    .min(1)
    .max(50),
  customer: customerSchema,
  address: addressSchema,
  gift: z
    .object({ message: z.string().trim().max(GIFT_MESSAGE_MAX_LENGTH) })
    .nullable(),
  marketingConsent: z.boolean(),
});
export type CheckoutInput = z.input<typeof checkoutSchema>;
export type CheckoutData = z.output<typeof checkoutSchema>;

export const STEPS = ['Pagamento', 'Preparação', 'Entrega', 'Entregue'];

/** Situação do pedido em palavras do cliente. */
export function statusInfo(
  status: StorefrontOrderStatus | 'creating',
  { paid = false, review = false, confirming = false } = {},
): { title: string; text: string; step: number; problem?: boolean } {
  switch (status) {
    case 'creating':
      return {
        title: 'Registrando o pedido',
        text: 'Ainda não recebemos a confirmação da loja. Esta página se atualiza sozinha.',
        step: 0,
      };
    case 'awaiting_payment':
    case 'payment_failed':
      if (review)
        return {
          title: 'Pagamento em conferência',
          text: 'Recebemos um pagamento que a loja precisa conferir. Você não precisa pagar de novo.',
          step: 0,
        };
      if (confirming)
        return {
          title: 'Confirmando o pagamento',
          text: 'Se você já pagou, aguarde: a confirmação costuma levar poucos instantes e esta página se atualiza sozinha.',
          step: 0,
        };
      return status === 'awaiting_payment'
        ? {
            title: 'Aguardando o pagamento',
            text: 'O prazo de entrega começa a contar quando o pagamento for confirmado.',
            step: 0,
          }
        : {
            title: 'O pagamento não passou',
            text: 'Nenhum valor foi confirmado. Você pode tentar de novo.',
            step: 0,
            problem: true,
          };
    case 'paid':
      return {
        title: 'Pagamento confirmado',
        text: 'Vamos separar e conferir cada item.',
        step: 1,
      };
    case 'preparing':
      return {
        title: 'Em preparação',
        text: 'Estamos separando e conferindo cada item.',
        step: 1,
      };
    case 'shipped':
      return {
        title: 'Saiu para entrega',
        text: 'O seu pedido está a caminho.',
        step: 2,
      };
    case 'delivered':
      return {
        title: 'Pedido entregue',
        text: 'Esperamos que goste. Se algo não estiver certo, fale com a gente.',
        step: 4,
      };
    case 'cancelled':
      return {
        title: 'Pedido cancelado',
        text: paid
          ? 'Em caso de dúvida sobre o reembolso, fale com a gente.'
          : 'O pagamento não foi confirmado, e os itens voltaram para a loja. Se ainda quiser os produtos, faça um pedido novo.',
        step: -1,
        problem: true,
      };
  }
}
