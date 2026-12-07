import { Prisma, VariantType } from '@prisma/client';

export const VARIANT_TYPE_LABEL: Record<VariantType, string> = {
  frasco: 'Frasco',
  decant: 'Decant',
  splash: 'Body splash',
  spray: 'Perfumed spray',
  locao: 'Loção',
};

type LabelInput = {
  type: VariantType | null;
  volumeMl: Prisma.Decimal | string | number | null;
};

/**
 * Rótulo da variação, como "Decant 5 ml". A variação implícita antiga (sem
 * tipo) não tem rótulo: ela é o próprio produto.
 */
export function variantLabel(variant: LabelInput): string | null {
  if (!variant.type) return null;
  const volume =
    variant.volumeMl === null
      ? ''
      : ` ${new Prisma.Decimal(variant.volumeMl).toDecimalPlaces(2).toString()} ml`;
  return `${VARIANT_TYPE_LABEL[variant.type]}${volume}`;
}

/** Nome para listas e relatórios: "Asad · Decant 5 ml" ou só "Asad". */
export function variantDisplayName(productName: string, variant: LabelInput) {
  const label = variantLabel(variant);
  return label ? `${productName} · ${label}` : productName;
}
