import { Prisma, type ExternalPaymentMethod } from '@prisma/client';
import { z } from 'zod';

// D27: tabela contratada com o provedor, usada quando ele não informa a
// tarifa da venda. Percentual (`rate`, em %) mais valor fixo por venda.
const feeSchema = z.object({
  rate: z.coerce.number().min(0).max(100),
  fixed: z.coerce.number().min(0).default(0),
});

export const feeScheduleSchema = z.object({
  pix: feeSchema,
  // Chave: número de parcelas ("1" é à vista).
  credit_card: z
    .record(z.string().regex(/^(?:[1-9]|1[0-2])$/), feeSchema)
    .refine((value) => '1' in value, {
      message: 'Informe a taxa do crédito à vista.',
    }),
});

export type FeeSchedule = z.infer<typeof feeScheduleSchema>;

/** Parcelas de 1 a `upTo` sem taxa cadastrada: a loja pagaria sem saber. */
export function missingInstallments(schedule: FeeSchedule, upTo: number) {
  return Array.from({ length: upTo }, (_, i) => i + 1).filter(
    (n) => !(String(n) in schedule.credit_card),
  );
}

/** Tarifa estimada; `null` se a tabela não cobre o meio ou as parcelas. */
export function estimateFee(
  schedule: FeeSchedule,
  method: ExternalPaymentMethod | null,
  installments: number | null,
  amount: Prisma.Decimal,
): Prisma.Decimal | null {
  const entry =
    method === 'pix'
      ? schedule.pix
      : method === 'credit_card'
        ? schedule.credit_card[String(installments ?? 1)]
        : undefined;
  if (!entry) return null;
  return amount
    .mul(entry.rate)
    .div(100)
    .add(entry.fixed)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
