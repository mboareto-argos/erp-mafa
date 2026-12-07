'use client';

import { FormEvent, useState } from 'react';
import { Droplets, Undo2, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { SelectControl, SelectField } from '@/components/ui/select-field';
import { notify } from '@/components/ui/toaster';
import { formatCents, toCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useSubmit } from '@/components/catalog/catalog-submit';

export type FractioningOperation = {
  id: string;
  type: 'fraction' | 'reversal';
  decantVariantId: string | null;
  quantity: number;
  volumeMl: string;
  lossMl: string;
  lossReason: string | null;
  unitCost: string | null;
  lossCost: string;
  createdAt: string;
  reversible: number;
};

export type OpenBottle = {
  id: string;
  productVariantId: string;
  originalMl: string;
  remainingMl: string;
  status: 'open' | 'exhausted';
  openedAt: string;
  operations: FractioningOperation[];
};

type Option = { id: string; label: string };
type Frasco = Option & { stock: number | null };

const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso));
const ml = (value: string | number) =>
  `${Number(value).toLocaleString('pt-BR')} ml`;

async function post(path: string, body: object) {
  const response = await fetch(`/api/inventory/fractioning/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as {
    message?: string;
  };
  if (!response.ok)
    throw new Error(result.message ?? 'Não foi possível concluir.');
  return result;
}

type DialogState =
  | { kind: 'open'; frasco: Frasco }
  | { kind: 'fraction'; bottle: OpenBottle }
  | { kind: 'reverse'; operation: FractioningOperation }
  | null;

// Fase 2, PR-E (ADR-0006; decisão D5): decants tirados de um frasco aberto.
// Consultar pede view_inventory; abrir, fracionar e reverter, adjust_stock
// (sem a permissão, os botões não aparecem — DS-PERM-001).
export function FractioningPanel({
  productName,
  frascos,
  decants,
  packaging,
  bottles,
  canOperate,
}: {
  productName: string;
  frascos: Frasco[];
  decants: (Option & { volumeMl: number })[];
  packaging: Option[];
  bottles: OpenBottle[];
  canOperate: boolean;
}) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const close = () => setDialog(null);
  const label = new Map<string, string>(
    [...frascos, ...decants].map((item) => [item.id, item.label]),
  );
  const open = bottles.filter((bottle) => bottle.status === 'open');
  const exhausted = bottles.filter((bottle) => bottle.status === 'exhausted');

  return (
    <section
      aria-labelledby="fractioning-title"
      className="grid gap-4 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6"
    >
      <div className="grid gap-1">
        <h2
          id="fractioning-title"
          className="flex items-center gap-2 text-lg font-semibold"
        >
          <Droplets className="size-5 text-neutral-500" aria-hidden="true" />
          Fracionamento
        </h2>
        <p className="text-sm text-neutral-500">
          Abra um frasco para tirar decants. O frasco aberto não volta a ser
          vendido inteiro.
        </p>
      </div>

      {canOperate && (
        <ul className="grid gap-2">
          {frascos.map((frasco) => (
            <li
              key={frasco.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-neutral-25 p-3 text-sm"
            >
              <span className="text-neutral-900">
                {frasco.label}
                {frasco.stock !== null && (
                  <span className="text-neutral-500">
                    {' '}
                    · {frasco.stock} em estoque
                  </span>
                )}
              </span>
              <button
                type="button"
                className="button button-secondary compact-button"
                disabled={frasco.stock !== null && frasco.stock <= 0}
                onClick={() => setDialog({ kind: 'open', frasco })}
              >
                Abrir frasco
              </button>
            </li>
          ))}
        </ul>
      )}

      {open.length === 0 && (
        <p className="rounded-md border border-dashed border-neutral-200 p-4 text-sm text-neutral-500">
          Nenhum frasco aberto.
        </p>
      )}

      {[...open, ...exhausted].map((bottle) => {
        const used =
          1 - Number(bottle.remainingMl) / Number(bottle.originalMl || 1);
        return (
          <article
            key={bottle.id}
            className={cn(
              'grid gap-3 rounded-md border border-neutral-100 p-3',
              bottle.status === 'exhausted' && 'opacity-70',
            )}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="grid gap-1">
                <p className="text-sm font-semibold text-neutral-900">
                  {label.get(bottle.productVariantId) ?? 'Frasco'} · aberto em{' '}
                  {dateLabel(bottle.openedAt)}
                </p>
                <p className="text-sm text-neutral-700">
                  {bottle.status === 'exhausted'
                    ? 'Esgotado'
                    : `Restam ${ml(bottle.remainingMl)} de ${ml(bottle.originalMl)}`}
                </p>
              </div>
              {canOperate && bottle.status === 'open' && (
                <button
                  type="button"
                  className="button button-primary compact-button"
                  onClick={() => setDialog({ kind: 'fraction', bottle })}
                >
                  Fracionar
                </button>
              )}
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-neutral-50"
              role="img"
              aria-label={`${Math.round((1 - used) * 100)}% do frasco restante`}
            >
              <div
                className="h-full bg-brand-accent"
                style={{ width: `${Math.round((1 - used) * 100)}%` }}
              />
            </div>
            {bottle.operations.length > 0 && (
              <ul className="grid gap-1.5 text-sm">
                {bottle.operations.map((operation) => (
                  <li
                    key={operation.id}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="text-neutral-700">
                      {dateLabel(operation.createdAt)} ·{' '}
                      {operation.type === 'reversal'
                        ? `${operation.quantity} voltaram ao frasco (+${ml(-Number(operation.volumeMl))})`
                        : [
                            operation.quantity > 0
                              ? `${operation.quantity} × ${label.get(operation.decantVariantId ?? '') ?? 'decant'}${
                                  operation.unitCost
                                    ? ` a ${formatCents(toCents(operation.unitCost))}`
                                    : ''
                                }`
                              : null,
                            Number(operation.lossMl) > 0
                              ? `perda de ${ml(operation.lossMl)}${operation.lossReason ? ` (${operation.lossReason})` : ''}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                    </span>
                    {canOperate && operation.reversible > 0 && (
                      <button
                        type="button"
                        className={buttonVariants({
                          variant: 'tertiary',
                          size: 'sm',
                        })}
                        onClick={() =>
                          setDialog({ kind: 'reverse', operation })
                        }
                      >
                        <Undo2 className="size-4" aria-hidden="true" />
                        Voltar ao frasco
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </article>
        );
      })}

      {dialog?.kind === 'open' && (
        <OpenDialog
          frasco={dialog.frasco}
          productName={productName}
          onClose={close}
        />
      )}
      {dialog?.kind === 'fraction' && (
        <FractionDialog
          bottle={dialog.bottle}
          decants={decants}
          packaging={packaging}
          productName={productName}
          onClose={close}
        />
      )}
      {dialog?.kind === 'reverse' && (
        <ReverseDialog
          operation={dialog.operation}
          productName={productName}
          onClose={close}
        />
      )}
    </section>
  );
}

function Shell({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Actions({ pending, label }: { pending: boolean; label: string }) {
  return (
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
        {pending ? 'Salvando…' : label}
      </button>
    </div>
  );
}

function OpenDialog({
  frasco,
  productName,
  onClose,
}: {
  frasco: Frasco;
  productName: string;
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await post('bottles', { productVariantId: frasco.id });
      notify.success('Frasco aberto', productName);
    });
  }
  return (
    <Shell
      title="Abrir frasco"
      description={`Sai 1 unidade de ${frasco.label} do estoque. O frasco aberto passa a ter só volume e não volta a ser vendido inteiro.`}
      onClose={onClose}
    >
      <form className="dialog-form" onSubmit={submit}>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Actions pending={pending} label="Abrir frasco" />
      </form>
    </Shell>
  );
}

function FractionDialog({
  bottle,
  decants,
  packaging,
  productName,
  onClose,
}: {
  bottle: OpenBottle;
  decants: (Option & { volumeMl: number })[];
  packaging: Option[];
  productName: string;
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);
  const [decantId, setDecantId] = useState(decants[0]?.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const [lossMl, setLossMl] = useState(0);
  const [reason, setReason] = useState('');
  const [items, setItems] = useState<string[]>([]);
  const decant = decants.find((item) => item.id === decantId);
  const used = (decant?.volumeMl ?? 0) * quantity + lossMl;
  const remaining = Number(bottle.remainingMl) - used;
  const names = new Map(packaging.map((item) => [item.id, item.label]));

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await post(`bottles/${bottle.id}/fraction`, {
        decantVariantId: quantity > 0 ? decantId || null : null,
        quantity,
        lossMl,
        lossReason: reason.trim() || null,
        packagingVariantIds: items,
      });
      notify.success(
        quantity > 0
          ? `${quantity} ${quantity === 1 ? 'decant' : 'decants'} no estoque`
          : 'Perda registrada',
        productName,
      );
    });
  }

  return (
    <Shell
      title="Fracionar"
      description={`O frasco tem ${ml(bottle.remainingMl)}. O custo de cada decant é proporcional ao volume, mais as embalagens escolhidas.`}
      onClose={onClose}
    >
      <form className="dialog-form" onSubmit={submit} noValidate>
        <SelectField
          label="Decant"
          value={decantId}
          onChange={(event) => setDecantId(event.target.value)}
        >
          {decants.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </SelectField>
        <div className="grid grid-cols-2 gap-3">
          <div className="field">
            <label htmlFor="fraction-quantity">Quantos decants</label>
            <input
              id="fraction-quantity"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000}
              value={quantity}
              onChange={(event) =>
                setQuantity(Math.max(0, Math.trunc(Number(event.target.value))))
              }
            />
          </div>
          <div className="field">
            <label htmlFor="fraction-loss">Perda (ml)</label>
            <input
              id="fraction-loss"
              type="number"
              inputMode="decimal"
              min={0}
              step={0.5}
              value={lossMl}
              onChange={(event) =>
                setLossMl(Math.max(0, Number(event.target.value) || 0))
              }
            />
          </div>
        </div>
        {lossMl > 0 && (
          <div className="field">
            <label htmlFor="fraction-reason">Motivo da perda</label>
            <input
              id="fraction-reason"
              maxLength={200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ex.: respingo ao envasar"
            />
          </div>
        )}
        {quantity > 0 && packaging.length > 0 && (
          <div className="grid gap-2">
            <label
              htmlFor="fraction-packaging"
              className="text-sm font-semibold text-neutral-900"
            >
              Embalagens (uma por decant, opcional)
            </label>
            {items.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {items.map((id) => (
                  <li
                    key={id}
                    className="inline-flex items-center gap-1 rounded-sm bg-neutral-50 py-1 pr-1 pl-2 text-sm"
                  >
                    {names.get(id)}
                    <button
                      type="button"
                      className="rounded-sm p-0.5 text-neutral-500 hover:text-neutral-900"
                      aria-label={`Tirar ${names.get(id)}`}
                      onClick={() =>
                        setItems(items.filter((item) => item !== id))
                      }
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {items.length < 5 && (
              <SelectControl
                id="fraction-packaging"
                controlClassName="field"
                value=""
                onChange={(event) => {
                  if (event.target.value)
                    setItems([...items, event.target.value]);
                }}
              >
                <option value="">Adicionar embalagem</option>
                {packaging
                  .filter((item) => !items.includes(item.id))
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
              </SelectControl>
            )}
          </div>
        )}
        <p
          className={cn(
            'text-sm',
            remaining < 0 ? 'text-danger-600' : 'text-neutral-700',
          )}
        >
          Usa {ml(used)}.{' '}
          {remaining < 0
            ? 'Passa do que resta no frasco.'
            : `Restam ${ml(remaining)}.`}
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Actions pending={pending} label="Fracionar" />
      </form>
    </Shell>
  );
}

function ReverseDialog({
  operation,
  productName,
  onClose,
}: {
  operation: FractioningOperation;
  productName: string;
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);
  const [quantity, setQuantity] = useState(operation.reversible);
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await post(`operations/${operation.id}/reverse`, { quantity });
      notify.success('Decants de volta ao frasco', productName);
    });
  }
  return (
    <Shell
      title="Voltar ao frasco"
      description={`Até ${operation.reversible} decant(s) desta operação podem voltar, se ainda estiverem no estoque. Os vendidos não voltam, e a perda não volta.`}
      onClose={onClose}
    >
      <form className="dialog-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="reverse-quantity">Quantos decants</label>
          <input
            id="reverse-quantity"
            type="number"
            inputMode="numeric"
            min={1}
            max={operation.reversible}
            value={quantity}
            onChange={(event) =>
              setQuantity(Math.max(1, Math.trunc(Number(event.target.value))))
            }
          />
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <Actions pending={pending} label="Voltar ao frasco" />
      </form>
    </Shell>
  );
}
