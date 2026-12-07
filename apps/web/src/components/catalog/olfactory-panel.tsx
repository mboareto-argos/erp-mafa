'use client';

import Link from 'next/link';
import { BadgeCheck, Pencil, Sparkles } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { notify } from '@/components/ui/toaster';
import {
  LAYER_LABEL,
  PROFILE_GAP_LABEL,
  STATUS_LABEL,
  notesOf,
  type NoteLayer,
  type OlfactoryProfile,
  type OlfactoryTerm,
} from '@/lib/olfactory';
import { cn } from '@/lib/utils';
import { send, useSubmit } from './catalog-submit';

const LAYERS: NoteLayer[] = ['saida', 'coracao', 'fundo'];

// Fase 2, PR-D: resumo da ficha olfativa na página do produto. Editar exige
// manage_catalog; aprovar, approve_olfactory_profile (só o proprietário).
// Sem a permissão, o botão não aparece (DS-PERM-001).
export function OlfactoryPanel({
  productId,
  productName,
  profile,
  terms,
  canEdit,
  canApprove,
}: {
  productId: string;
  productName: string;
  profile: OlfactoryProfile | null;
  terms: OlfactoryTerm[];
  canEdit: boolean;
  canApprove: boolean;
}) {
  const { pending, run } = useSubmit(() => undefined);
  const name = new Map(terms.map((term) => [term.id, term.name]));
  const family = profile?.familyId ? name.get(profile.familyId) : null;
  const sensations = profile?.sensations.map((id) => name.get(id)) ?? [];

  function approve() {
    void run(async () => {
      try {
        await send(
          `/api/catalog/products/${productId}/olfactory-profile/approve`,
          'POST',
        );
        notify.success('Ficha aprovada', productName);
      } catch (error) {
        notify.error(
          'Não foi possível aprovar',
          error instanceof Error ? error.message : undefined,
        );
      }
    });
  }

  return (
    <section
      aria-labelledby="olfactory-title"
      className="grid gap-4 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2
            id="olfactory-title"
            className="flex items-center gap-2 text-lg font-semibold"
          >
            <Sparkles className="size-5 text-neutral-500" aria-hidden="true" />
            Ficha olfativa
            {profile && (
              <span
                className={cn(
                  'rounded-sm px-2 py-0.5 text-xs font-semibold',
                  profile.status === 'aprovada'
                    ? 'bg-brand-accent-subtle text-neutral-900'
                    : 'bg-neutral-50 text-neutral-700',
                )}
              >
                {STATUS_LABEL[profile.status]}
              </span>
            )}
          </h2>
          <p className="text-sm text-neutral-500">
            {!profile
              ? 'Ainda sem ficha. Só a ficha aprovada aparece no site.'
              : profile.status === 'aprovada'
                ? 'Aprovada. Se for editada, volta para revisão.'
                : profile.missing.length > 0
                  ? `Para aprovar, falta: ${profile.missing
                      .map((gap) => PROFILE_GAP_LABEL[gap])
                      .join(', ')}.`
                  : 'Completa, esperando aprovação do proprietário.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Link
              href={`/produtos/${productId}/ficha`}
              className="button button-secondary compact-button"
            >
              <Pencil className="size-4" aria-hidden="true" />
              {profile ? 'Editar ficha' : 'Criar ficha'}
            </Link>
          )}
          {canApprove &&
            profile?.status === 'em_revisao' &&
            profile.missing.length === 0 && (
              <button
                type="button"
                className="button button-primary compact-button"
                disabled={pending}
                onClick={approve}
              >
                <BadgeCheck className="size-4" aria-hidden="true" />
                Aprovar ficha
              </button>
            )}
        </div>
      </div>

      {profile && (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {family && (
            <div>
              <dt className="text-xs text-neutral-500">Família</dt>
              <dd className="text-neutral-900">{family}</dd>
            </div>
          )}
          {sensations.length > 0 && (
            <div>
              <dt className="text-xs text-neutral-500">Sensações</dt>
              <dd className="text-neutral-900">{sensations.join(', ')}</dd>
            </div>
          )}
          {profile.tagline && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-neutral-500">Frase de impacto</dt>
              <dd className="text-neutral-900">{profile.tagline}</dd>
            </div>
          )}
          {profile.notesUndisclosed ? (
            <div className="sm:col-span-2">
              <dt className="text-xs text-neutral-500">Notas</dt>
              <dd className="text-neutral-900">
                A marca não divulga a composição.
              </dd>
            </div>
          ) : (
            LAYERS.map((layer) => {
              const notes = notesOf(profile, layer);
              if (notes.length === 0) return null;
              return (
                <div key={layer}>
                  <dt className="text-xs text-neutral-500">
                    {LAYER_LABEL[layer]}
                  </dt>
                  <dd className="text-neutral-900">
                    {notes.map((note) => name.get(note.termId)).join(', ')}
                  </dd>
                </div>
              );
            })
          )}
        </dl>
      )}

      {canEdit && (
        <Link
          href="/produtos/curadoria"
          className={cn(
            buttonVariants({ variant: 'tertiary', size: 'sm' }),
            'justify-self-start',
          )}
        >
          Listas da curadoria
        </Link>
      )}
    </section>
  );
}
