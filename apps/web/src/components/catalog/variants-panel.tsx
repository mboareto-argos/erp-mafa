'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { Plus, ShoppingBag, ShoppingCart } from 'lucide-react';
import { CurrencyInput } from '@/components/ui/currency-input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select-field';
import {
  VARIANT_TYPE_LABEL,
  siteMargin,
  variantLabel,
  type VariantType,
} from '@/lib/catalog';
import { formatCents, toCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { send, useSubmit } from './catalog-submit';

export type PanelVariant = {
  id: string;
  skuVariant: string;
  barcode?: string | null;
  type?: VariantType | null;
  volumeMl?: string | null;
  status?: 'active' | 'inactive';
  prices?: { salePrice: string; costPrice?: string }[];
  sitePrice?: { salePrice: string } | null;
  /** Fase 3, PR-D: sem saldo livre, o site vende por encomenda. */
  acceptsBackorder?: boolean;
};

type Props = {
  productId: string;
  productName: string;
  productSku: string;
  productActive: boolean;
  variants: PanelVariant[];
  stock: Record<string, number> | null;
  canManage: boolean;
  canSell: boolean;
  canBuy: boolean;
  /** Custo logístico estimado por pedido (D20); null sem permissão. */
  logisticsCost?: string | null;
};

const TYPES = Object.entries(VARIANT_TYPE_LABEL) as [VariantType, string][];

// Fase 2 (ADR-0009, ADR-0018, ADR-0019): cada variação tem SKU, código de
// barras, preço da loja, preço do site opcional, custo e estoque próprios.
// O custo só é lido: ele vem dos recebimentos (DS-FORM-004).
export function VariantsPanel({
  productId,
  productName,
  productSku,
  productActive,
  variants,
  stock,
  canManage,
  canSell,
  canBuy,
  logisticsCost = null,
}: Props) {
  const [dialog, setDialog] = useState<
    | { kind: 'create' }
    | { kind: 'edit'; variant: PanelVariant }
    | { kind: 'price'; variant: PanelVariant }
    | { kind: 'status'; variant: PanelVariant }
    | null
  >(null);
  const close = () => setDialog(null);
  const untyped = variants.some((variant) => !variant.type);

  return (
    <section
      aria-labelledby="variants-title"
      className="grid gap-3 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="variants-title" className="text-lg font-semibold">
            Variações
          </h2>
          <p className="text-sm text-neutral-500">
            Frasco, decant e outros tamanhos, cada um com preço e estoque
            próprios.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            className="button button-secondary compact-button"
            onClick={() => setDialog({ kind: 'create' })}
          >
            <Plus className="size-4" aria-hidden="true" />
            Nova variação
          </button>
        )}
      </div>

      <ul className="grid gap-2">
        {variants.map((variant) => {
          const price = variant.prices?.[0];
          const inactive = variant.status === 'inactive';
          const quantity = stock ? (stock[variant.id] ?? 0) : null;
          return (
            <li
              key={variant.id}
              className={cn(
                'grid gap-2 rounded-md border border-neutral-100 p-3 sm:grid-cols-[minmax(0,1fr)_auto]',
                inactive && 'bg-neutral-25',
              )}
            >
              <div className="grid gap-1">
                <p className="font-semibold text-neutral-900">
                  {variantLabel(variant) ?? 'Padrão (sem tipo)'}
                  {inactive && (
                    <span className="ml-2 rounded-sm bg-neutral-50 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                      Inativa
                    </span>
                  )}
                  {variant.acceptsBackorder && !inactive && (
                    <span className="ml-2 rounded-sm bg-neutral-50 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                      Aceita encomenda
                    </span>
                  )}
                </p>
                <p className="font-mono text-xs text-neutral-500">
                  {variant.skuVariant}
                  {variant.barcode ? ` · ${variant.barcode}` : ''}
                </p>
                <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <div>
                    <dt className="inline text-neutral-500">Loja: </dt>
                    <dd className="inline font-semibold tabular-nums">
                      {price ? formatCents(toCents(price.salePrice)) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-neutral-500">Site: </dt>
                    <dd className="inline tabular-nums">
                      {variant.sitePrice
                        ? formatCents(toCents(variant.sitePrice.salePrice))
                        : 'igual à loja'}
                    </dd>
                  </div>
                  {price?.costPrice !== undefined && (
                    <div>
                      <dt className="inline text-neutral-500">Custo: </dt>
                      <dd className="inline tabular-nums">
                        {formatCents(toCents(price.costPrice))}
                      </dd>
                    </div>
                  )}
                  {price?.costPrice !== undefined &&
                    logisticsCost !== null &&
                    (() => {
                      const margin = siteMargin(
                        variant.sitePrice?.salePrice ?? price.salePrice,
                        price.costPrice,
                        logisticsCost,
                      );
                      return margin ? (
                        <div>
                          <dt className="inline text-neutral-500">
                            Margem no site:{' '}
                          </dt>
                          <dd className="inline tabular-nums">
                            {formatCents(margin.cents)} (
                            {margin.percent.toFixed(1).replace('.', ',')}%)
                          </dd>
                        </div>
                      ) : null;
                    })()}
                  {quantity !== null && (
                    <div>
                      <dt className="inline text-neutral-500">Estoque: </dt>
                      <dd className="inline tabular-nums">{quantity}</dd>
                    </div>
                  )}
                </dl>
              </div>
              <div className="flex flex-wrap items-start gap-2 sm:justify-end">
                {productActive && !inactive && canSell && (
                  <Link
                    className="button button-tertiary compact-button"
                    href={`/vendas/nova?adicionar=${variant.id}`}
                    aria-label={`Vender ${variantLabel(variant) ?? productName}`}
                  >
                    <ShoppingCart className="size-4" aria-hidden="true" />
                    Vender
                  </Link>
                )}
                {productActive && !inactive && canBuy && (
                  <Link
                    className="button button-tertiary compact-button"
                    href={`/compras/nova?adicionar=${variant.id}`}
                    aria-label={`Comprar ${variantLabel(variant) ?? productName}`}
                  >
                    <ShoppingBag className="size-4" aria-hidden="true" />
                    Comprar
                  </Link>
                )}
                {canManage && (
                  <>
                    <button
                      type="button"
                      className="button button-tertiary compact-button"
                      onClick={() => setDialog({ kind: 'price', variant })}
                    >
                      Preço
                    </button>
                    <button
                      type="button"
                      className="button button-tertiary compact-button"
                      onClick={() => setDialog({ kind: 'edit', variant })}
                    >
                      Editar
                    </button>
                    {(inactive || variants.length > 1) && (
                      <button
                        type="button"
                        className="button button-tertiary compact-button"
                        onClick={() => setDialog({ kind: 'status', variant })}
                      >
                        {inactive ? 'Reativar' : 'Inativar'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {canManage && (
        <>
          <VariantFormDialog
            open={dialog?.kind === 'create' || dialog?.kind === 'edit'}
            onClose={close}
            productId={productId}
            productSku={productSku}
            variant={dialog?.kind === 'edit' ? dialog.variant : undefined}
            blockedByUntyped={dialog?.kind === 'create' && untyped}
          />
          {dialog?.kind === 'price' && (
            <VariantPriceDialog
              productId={productId}
              variant={dialog.variant}
              logisticsCost={logisticsCost}
              onClose={close}
            />
          )}
          {dialog?.kind === 'status' && (
            <VariantStatusDialog
              productId={productId}
              variant={dialog.variant}
              onClose={close}
            />
          )}
        </>
      )}
    </section>
  );
}

const number = (value: FormDataEntryValue | null) =>
  Number(value?.toString().replace(',', '.'));

function VariantFormDialog({
  open,
  onClose,
  productId,
  productSku,
  variant,
  blockedByUntyped,
}: {
  open: boolean;
  onClose: () => void;
  productId: string;
  productSku: string;
  variant?: PanelVariant;
  blockedByUntyped: boolean;
}) {
  const { pending, error, run } = useSubmit(onClose);
  const editing = Boolean(variant);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const barcode = form.get('barcode')?.toString().trim() ?? '';
    const body = {
      skuVariant: form.get('skuVariant')?.toString().trim(),
      type: form.get('type')?.toString(),
      volumeMl: number(form.get('volumeMl')),
      barcode: barcode || (editing ? null : undefined),
      ...(editing
        ? { acceptsBackorder: form.get('acceptsBackorder') === 'on' }
        : form.get('salePrice')
          ? { salePrice: number(form.get('salePrice')) }
          : {}),
    };
    void run(() =>
      editing
        ? send(
            `/api/catalog/products/${productId}/variants/${variant!.id}`,
            'PATCH',
            body,
          )
        : send(`/api/catalog/products/${productId}/variants`, 'POST', body),
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>
              {editing ? 'Editar variação' : 'Nova variação'}
            </DialogTitle>
            <DialogDescription>
              {blockedByUntyped
                ? 'Antes, defina o tipo e o volume da variação atual em "Editar".'
                : 'O custo não é digitado: começa em zero e vem das compras recebidas.'}
            </DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        <form
          key={variant?.id ?? 'new'}
          className="dialog-form"
          onSubmit={submit}
          noValidate
        >
          <SelectField
            label="Tipo"
            name="type"
            required
            defaultValue={variant?.type ?? (editing ? 'frasco' : 'decant')}
          >
            {TYPES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <div className="field">
            <label htmlFor="variant-volume">Volume (ml)</label>
            <input
              id="variant-volume"
              name="volumeMl"
              inputMode="decimal"
              required
              defaultValue={variant?.volumeMl ? Number(variant.volumeMl) : ''}
            />
          </div>
          <div className="field">
            <label htmlFor="variant-sku">SKU da variação</label>
            <input
              id="variant-sku"
              name="skuVariant"
              required
              maxLength={60}
              defaultValue={variant?.skuVariant ?? `${productSku}-`}
            />
          </div>
          <div className="field">
            <label htmlFor="variant-barcode">Código de barras (opcional)</label>
            <input
              id="variant-barcode"
              name="barcode"
              maxLength={128}
              defaultValue={variant?.barcode ?? ''}
            />
          </div>
          {editing && (
            <label className="flex items-start gap-3 text-sm text-neutral-900">
              <input
                type="checkbox"
                name="acceptsBackorder"
                defaultChecked={variant?.acceptsBackorder ?? false}
                className="mt-1 size-5 accent-brand-accent"
              />
              <span>
                <strong className="block">Aceita encomenda no site</strong>
                <span className="text-neutral-500">
                  Sem estoque livre, o site oferece por encomenda em vez de
                  mostrar esgotado.
                </span>
              </span>
            </label>
          )}
          {!editing && (
            <CurrencyInput
              label="Preço de venda na loja (opcional)"
              name="salePrice"
              min={0.01}
            />
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <DialogClose asChild>
              <button className="button button-secondary" type="button">
                Cancelar
              </button>
            </DialogClose>
            <button
              className="button button-primary compact-button"
              type="submit"
              disabled={pending || blockedByUntyped}
            >
              {pending ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VariantPriceDialog({
  productId,
  variant,
  logisticsCost,
  onClose,
}: {
  productId: string;
  variant: PanelVariant;
  logisticsCost: string | null;
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);
  const [channel, setChannel] = useState<'loja' | 'site'>('loja');
  const storePrice = variant.prices?.[0];
  const initialPrice =
    channel === 'site'
      ? (variant.sitePrice?.salePrice ?? storePrice?.salePrice)
      : storePrice?.salePrice;
  const [typed, setTyped] = useState<Record<string, string>>({});
  // Prévia da margem no site com o custo logístico (D20). No preço da loja,
  // a prévia vale para o site só quando ele não tem preço próprio.
  const showsSiteMargin =
    logisticsCost !== null &&
    storePrice?.costPrice !== undefined &&
    (channel === 'site' || !variant.sitePrice);
  const margin = showsSiteMargin
    ? siteMargin(
        typed[channel] ?? initialPrice,
        storePrice?.costPrice,
        logisticsCost,
      )
    : null;
  const label = variantLabel(variant) ?? 'esta variação';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() =>
      send(`/api/catalog/products/${productId}/reprice`, 'POST', {
        productVariantId: variant.id,
        salePrice: number(form.get('salePrice')),
        reason: form.get('reason'),
        ...(channel === 'site' ? { channel: 'site' } : {}),
      }),
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>Preço · {label}</DialogTitle>
            <DialogDescription>
              O preço da loja vale também para o site, a menos que você defina
              um preço só do site. O custo não muda.
            </DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        <form className="dialog-form" onSubmit={submit} noValidate>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-semibold text-neutral-700">
              Qual preço
            </legend>
            {(
              [
                ['loja', 'Loja', 'Vale para a loja e para o site.'],
                ['site', 'Só no site', 'A loja continua com o preço dela.'],
              ] as const
            ).map(([option, title, hint]) => (
              <label
                key={option}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-md border p-3',
                  channel === option
                    ? 'border-brand-accent bg-brand-accent-subtle'
                    : 'border-neutral-200',
                )}
              >
                <input
                  type="radio"
                  name="channel"
                  value={option}
                  checked={channel === option}
                  onChange={() => setChannel(option)}
                  className="mt-1 accent-brand-accent"
                />
                <span>
                  <strong className="block text-sm font-semibold text-neutral-900">
                    {title}
                  </strong>
                  <span className="text-xs text-neutral-500">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <CurrencyInput
            key={channel}
            label="Novo preço"
            name="salePrice"
            required
            min={0.01}
            defaultValue={initialPrice}
            onValueChange={(value) =>
              setTyped((current) => ({ ...current, [channel]: value }))
            }
          />
          {margin && (
            <p className="text-sm text-neutral-700" role="status">
              Margem no site, já com {formatCents(toCents(logisticsCost))} de
              entrega:{' '}
              <strong className="tabular-nums">
                {formatCents(margin.cents)} (
                {margin.percent.toFixed(1).replace('.', ',')}%)
              </strong>
            </p>
          )}
          <div className="field">
            <label htmlFor="variant-reason">Motivo da alteração</label>
            <textarea
              id="variant-reason"
              name="reason"
              required
              maxLength={500}
              placeholder="Ex.: ajuste de margem"
            />
          </div>
          {variant.sitePrice && (
            <button
              type="button"
              className="button button-tertiary compact-button justify-self-start"
              disabled={pending}
              onClick={() =>
                void run(() =>
                  send(
                    `/api/catalog/products/${productId}/variants/${variant.id}/site-price`,
                    'DELETE',
                  ),
                )
              }
            >
              Usar o preço da loja no site
            </button>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <DialogClose asChild>
              <button className="button button-secondary" type="button">
                Cancelar
              </button>
            </DialogClose>
            <button
              className="button button-primary compact-button"
              type="submit"
              disabled={pending}
            >
              {pending ? 'Salvando…' : 'Salvar preço'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function VariantStatusDialog({
  productId,
  variant,
  onClose,
}: {
  productId: string;
  variant: PanelVariant;
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);
  const deactivating = variant.status !== 'inactive';
  const label = variantLabel(variant) ?? 'esta variação';
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>
              {deactivating ? 'Inativar' : 'Reativar'} {label}
            </DialogTitle>
            <DialogDescription>
              {deactivating
                ? 'A variação sai de vendas, compras e kits. Estoque e histórico continuam.'
                : 'A variação volta a aparecer em vendas, compras e kits.'}
            </DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <DialogClose asChild>
            <button className="button button-secondary" type="button">
              Cancelar
            </button>
          </DialogClose>
          <button
            className="button button-primary compact-button"
            type="button"
            disabled={pending}
            onClick={() =>
              void run(() =>
                send(
                  `/api/catalog/products/${productId}/variants/${variant.id}`,
                  'PATCH',
                  { action: deactivating ? 'deactivate' : 'activate' },
                ),
              )
            }
          >
            {pending ? 'Salvando…' : deactivating ? 'Inativar' : 'Reativar'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
