'use client';

import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { CurrencyInput } from '@/components/ui/currency-input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { SelectField } from '@/components/ui/select-field';
import { formatCents, toCents } from '@/lib/money';
import {
  PROMOTION_STATUS_LABEL,
  localInputToIso,
  type Promotion,
} from '@/lib/promotions';
import { cn } from '@/lib/utils';
import { send, useSubmit } from './catalog-submit';

type VariantOption = { id: string; label: string };

// Fuso fixo: o servidor (UTC) e o navegador precisam mostrar o mesmo
// horário, senão a página não hidrata.
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

// Fase 3, PR-C (ADR-0018, itens 2 e 3): promoção do site por variação, com
// início e fim. O preço "de" é calculado pelo ERP (menor preço praticado nos
// 30 dias antes do início) e nunca é digitado. Para mudar uma promoção,
// cancela e cria outra: o histórico fica.
export function PromotionsPanel({
  productId,
  variants,
  promotions,
  canManage,
}: {
  productId: string;
  variants: VariantOption[];
  promotions: Promotion[];
  canManage: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<Promotion | null>(null);
  const label = (id: string) =>
    variants.find((variant) => variant.id === id)?.label ?? 'Variação';

  return (
    <section
      aria-labelledby="promotions-title"
      className="grid gap-3 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="promotions-title" className="text-lg font-semibold">
            Promoções no site
          </h2>
          <p className="text-sm text-neutral-500">
            Fora do período, o site volta sozinho ao preço normal.
          </p>
        </div>
        {canManage && variants.length > 0 && (
          <button
            type="button"
            className="button button-secondary compact-button"
            onClick={() => setCreating(true)}
          >
            <Plus className="size-4" aria-hidden="true" />
            Nova promoção
          </button>
        )}
      </div>

      {promotions.length === 0 ? (
        <p className="text-sm text-neutral-500">Nenhuma promoção cadastrada.</p>
      ) : (
        <ul className="grid gap-2">
          {promotions.map((promotion) => {
            const open =
              promotion.status === 'ativa' || promotion.status === 'agendada';
            return (
              <li
                key={promotion.id}
                className={cn(
                  'grid gap-2 rounded-md border border-neutral-100 p-3 sm:grid-cols-[minmax(0,1fr)_auto]',
                  !open && 'bg-neutral-25',
                )}
              >
                <div className="grid gap-1">
                  <p className="font-semibold text-neutral-900">
                    {label(promotion.productVariantId)}
                    <span
                      className={cn(
                        'ml-2 rounded-sm px-2 py-0.5 text-xs font-semibold',
                        promotion.status === 'ativa'
                          ? 'bg-brand-accent-subtle text-neutral-900'
                          : 'bg-neutral-50 text-neutral-700',
                      )}
                    >
                      {PROMOTION_STATUS_LABEL[promotion.status]}
                    </span>
                  </p>
                  <p className="text-sm tabular-nums">
                    {promotion.referencePrice ? (
                      <>
                        <span className="text-neutral-500 line-through">
                          {formatCents(toCents(promotion.referencePrice))}
                        </span>{' '}
                      </>
                    ) : null}
                    <strong>
                      {formatCents(toCents(promotion.promoPrice))}
                    </strong>
                    {!promotion.referencePrice && (
                      <span className="text-neutral-500">
                        {' '}
                        · sem preço &ldquo;de&rdquo;
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {dateTime.format(new Date(promotion.startsAt))} até{' '}
                    {dateTime.format(new Date(promotion.endsAt))}
                    {promotion.reason ? ` · ${promotion.reason}` : ''}
                  </p>
                </div>
                {canManage && open && (
                  <div className="flex items-start sm:justify-end">
                    <button
                      type="button"
                      className="button button-tertiary compact-button"
                      onClick={() => setCancelling(promotion)}
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-neutral-500">
        O preço &ldquo;de&rdquo; é o menor preço do site nos 30 dias antes do
        início. Sem 30 dias de histórico, ou sem desconto sobre ele, o site
        mostra só o preço da promoção.
      </p>

      {creating && (
        <CreatePromotionDialog
          productId={productId}
          variants={variants}
          onClose={() => setCreating(false)}
        />
      )}
      {cancelling && (
        <CancelPromotionDialog
          productId={productId}
          promotion={cancelling}
          variantLabel={label(cancelling.productVariantId)}
          onClose={() => setCancelling(null)}
        />
      )}
    </section>
  );
}

function CreatePromotionDialog({
  productId,
  variants,
  onClose,
}: {
  productId: string;
  variants: VariantOption[];
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() =>
      send(`/api/catalog/products/${productId}/promotions`, 'POST', {
        productVariantId: form.get('productVariantId'),
        promoPrice: String(form.get('promoPrice') ?? ''),
        startsAt: localInputToIso(String(form.get('startsAt') ?? '')),
        endsAt: localInputToIso(String(form.get('endsAt') ?? '')),
        reason: String(form.get('reason') ?? '') || undefined,
      }),
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>Nova promoção no site</DialogTitle>
            <DialogDescription>
              Vale só para o site, entre o início e o fim. A loja não muda.
            </DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        <form className="dialog-form" onSubmit={submit} noValidate>
          <SelectField
            label="Variação"
            name="productVariantId"
            defaultValue={variants[0]?.id}
            required
          >
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.label}
              </option>
            ))}
          </SelectField>
          <CurrencyInput
            label="Preço da promoção"
            name="promoPrice"
            required
            min={0.01}
          />
          <div className="form-grid">
            <div className="field">
              <label htmlFor="promotion-start">Início</label>
              <input
                id="promotion-start"
                name="startsAt"
                type="datetime-local"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="promotion-end">Fim</label>
              <input
                id="promotion-end"
                name="endsAt"
                type="datetime-local"
                required
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="promotion-reason">Motivo (opcional)</label>
            <input
              id="promotion-reason"
              name="reason"
              maxLength={500}
              placeholder="Ex.: Dia das Mães"
            />
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <DialogClose asChild>
              <button className="button button-secondary" type="button">
                Voltar
              </button>
            </DialogClose>
            <button
              className="button button-primary compact-button"
              type="submit"
              disabled={pending}
            >
              {pending ? 'Salvando…' : 'Criar promoção'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelPromotionDialog({
  productId,
  promotion,
  variantLabel,
  onClose,
}: {
  productId: string;
  promotion: Promotion;
  variantLabel: string;
  onClose: () => void;
}) {
  const { pending, error, run } = useSubmit(onClose);
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>Cancelar promoção</DialogTitle>
            <DialogDescription>
              {variantLabel} a {formatCents(toCents(promotion.promoPrice))}. O
              site volta ao preço normal na hora. A promoção fica registrada
              como cancelada.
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
              Voltar
            </button>
          </DialogClose>
          <button
            className="button button-primary compact-button"
            type="button"
            disabled={pending}
            onClick={() =>
              void run(() =>
                send(
                  `/api/catalog/products/${productId}/promotions/${promotion.id}/cancel`,
                  'POST',
                ),
              )
            }
          >
            {pending ? 'Cancelando…' : 'Cancelar promoção'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
