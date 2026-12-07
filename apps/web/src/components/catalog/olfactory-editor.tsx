'use client';

import { FormEvent, ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { SelectControl, SelectField } from '@/components/ui/select-field';
import { notify } from '@/components/ui/toaster';
import {
  CONTEXT_GROUP_LABEL,
  EDITORIAL_FIELDS,
  FIXATION_LABEL,
  LAYER_LABEL,
  PROJECTION_LABEL,
  REFERENCE_TYPE_LABEL,
  notesOf,
  profileForm,
  termsByKind,
  toPayload,
  type ContextGroup,
  type NoteLayer,
  type OlfactoryProfile,
  type OlfactoryTerm,
  type ProfileForm,
  type ReferenceType,
} from '@/lib/olfactory';
import { cn } from '@/lib/utils';
import { send } from './catalog-submit';

const LAYERS: NoteLayer[] = ['saida', 'coracao', 'fundo'];
const GROUPS = Object.keys(CONTEXT_GROUP_LABEL) as ContextGroup[];
const smallButton = buttonVariants({ variant: 'tertiary', size: 'sm' });

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-3 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6">
      <div>
        <h2 className="text-lg font-semibold text-neutral-900">{title}</h2>
        {hint && <p className="text-sm text-neutral-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

// Controle de escala: sem valor, aparece apagado no meio; entra na ficha
// quando a curadoria mexe ou clica nele.
function Scale({
  id,
  label,
  description,
  max,
  step,
  value,
  onChange,
}: {
  id: string;
  label: string;
  description?: string | null;
  max: number;
  step: number;
  value: number | undefined;
  onChange: (value: number) => void;
}) {
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-neutral-900">
          {label}
        </label>
        <span className="text-sm text-neutral-700 tabular-nums">
          {value ?? '—'}
          <span className="text-neutral-500"> / {max}</span>
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        step={step}
        value={value ?? max / 2}
        className={cn(
          'accent-brand-accent',
          value === undefined && 'opacity-40',
        )}
        onChange={(event) => onChange(Number(event.target.value))}
        // Sem valor, o controle já está no meio: um clique ou tecla ali
        // também conta como escolha.
        onClick={(event) => {
          if (value === undefined) onChange(Number(event.currentTarget.value));
        }}
        onKeyUp={(event) => {
          if (value === undefined) onChange(Number(event.currentTarget.value));
        }}
      />
      {description && <small className="form-hint">{description}</small>}
    </div>
  );
}

// Fase 2, PR-D (ADR-0009, itens 5 e 6; ADR-0019, itens 1 e 4): edição da
// ficha olfativa. Salvar grava a ficha inteira e a devolve para revisão.
export function OlfactoryEditor({
  productId,
  productName,
  profile,
  terms,
}: {
  productId: string;
  productName: string;
  profile: OlfactoryProfile | null;
  terms: OlfactoryTerm[];
}) {
  const router = useRouter();
  const [form, setForm] = useState<ProfileForm>(() => profileForm(profile));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const set = (patch: Partial<ProfileForm>) =>
    setForm((current) => ({ ...current, ...patch }));

  // Termo desativado continua visível se a ficha já o usa.
  const used = new Set([
    form.familyId,
    ...form.notes.map((note) => note.termId),
    ...form.accords.map((accord) => accord.termId),
    ...form.axes.map((axis) => axis.termId),
    ...form.contexts.map((context) => context.termId),
    ...form.sensations,
  ]);
  const list = (kind: OlfactoryTerm['kind']) =>
    termsByKind(terms, kind).filter((term) => term.active || used.has(term.id));
  const name = new Map(terms.map((term) => [term.id, term.name]));
  const notes = list('note');
  const accords = list('accord');

  function setAxis(termId: string, value: number) {
    set({
      axes: [
        ...form.axes.filter((axis) => axis.termId !== termId),
        { termId, value },
      ],
    });
  }

  function setContext(termId: string, score: number) {
    set({
      contexts: [
        ...form.contexts.filter((context) => context.termId !== termId),
        { termId, score },
      ],
    });
  }

  function toggleSensation(termId: string) {
    set({
      sensations: form.sensations.includes(termId)
        ? form.sensations.filter((id) => id !== termId)
        : [...form.sensations, termId],
    });
  }

  function setReference(
    index: number,
    patch: Partial<ProfileForm['references'][number]>,
  ) {
    set({
      references: form.references.map((reference, position) =>
        position === index ? { ...reference, ...patch } : reference,
      ),
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (form.references.some((ref) => ref.name.trim() && !ref.type)) {
      setError('Escolha o tipo de cada referência.');
      return;
    }
    setPending(true);
    setError(undefined);
    try {
      // Eixos e contextos na ordem das listas, como o site mostra.
      const order = new Map(terms.map((term) => [term.id, term.position]));
      const byPosition = (a: { termId: string }, b: { termId: string }) =>
        (order.get(a.termId) ?? 0) - (order.get(b.termId) ?? 0);
      await send(
        `/api/catalog/products/${productId}/olfactory-profile`,
        'PUT',
        toPayload({
          ...form,
          axes: [...form.axes].sort(byPosition),
          contexts: [...form.contexts].sort(byPosition),
        }),
      );
      notify.success('Ficha salva, em revisão', productName);
      router.push(`/produtos/${productId}`);
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Não foi possível salvar.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-5" onSubmit={submit} noValidate>
      <Section title="Perfil">
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Família"
            value={form.familyId ?? ''}
            onChange={(event) => set({ familyId: event.target.value || null })}
          >
            <option value="">Escolha</option>
            {list('family').map((term) => (
              <option key={term.id} value={term.id}>
                {term.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Fixação"
            value={form.fixation ?? ''}
            onChange={(event) =>
              set({ fixation: Number(event.target.value) || null })
            }
          >
            <option value="">Escolha</option>
            {FIXATION_LABEL.map((label, index) => (
              <option key={label} value={index + 1}>
                {index + 1} · {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Projeção"
            value={form.projection ?? ''}
            onChange={(event) =>
              set({ projection: Number(event.target.value) || null })
            }
          >
            <option value="">Escolha</option>
            {PROJECTION_LABEL.map((label, index) => (
              <option key={label} value={index + 1}>
                {index + 1} · {label}
              </option>
            ))}
          </SelectField>
        </div>
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-semibold text-neutral-900">
            Sensações
          </legend>
          <div className="flex flex-wrap gap-2">
            {list('sensation').map((term) => {
              const checked = form.sensations.includes(term.id);
              return (
                <label
                  key={term.id}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-sm border px-3 py-1.5 text-sm',
                    checked
                      ? 'border-brand-accent bg-brand-accent-subtle text-neutral-900'
                      : 'border-neutral-200 text-neutral-700',
                  )}
                >
                  <input
                    type="checkbox"
                    className="accent-brand-accent"
                    checked={checked}
                    onChange={() => toggleSensation(term.id)}
                  />
                  {term.name}
                </label>
              );
            })}
          </div>
        </fieldset>
      </Section>

      <Section
        title="DNA"
        hint="De 0 a 10 em cada eixo. A ficha só é aprovada com todos os eixos."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {list('axis').map((term) => (
            <Scale
              key={term.id}
              id={`axis-${term.id}`}
              label={term.name}
              description={term.description}
              max={10}
              step={1}
              value={form.axes.find((axis) => axis.termId === term.id)?.value}
              onChange={(value) => setAxis(term.id, value)}
            />
          ))}
        </div>
      </Section>

      <Section
        title="Quando usar"
        hint="De 0 a 100: o quanto combina com cada contexto."
      >
        {GROUPS.map((group) => {
          const items = list('context').filter(
            (term) => term.groupCode === group,
          );
          if (items.length === 0) return null;
          return (
            <div key={group} className="grid gap-3">
              <h3 className="text-sm font-semibold text-neutral-500 uppercase">
                {CONTEXT_GROUP_LABEL[group]}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {items.map((term) => (
                  <Scale
                    key={term.id}
                    id={`context-${term.id}`}
                    label={term.name}
                    max={100}
                    step={1}
                    value={
                      form.contexts.find(
                        (context) => context.termId === term.id,
                      )?.score
                    }
                    onChange={(value) => setContext(term.id, value)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </Section>

      <Section title="Notas e acordes">
        <label className="flex cursor-pointer items-center gap-3 rounded-md border border-neutral-100 p-3 text-sm">
          <input
            type="checkbox"
            className="accent-brand-accent"
            checked={form.notesUndisclosed}
            onChange={(event) =>
              set({ notesUndisclosed: event.target.checked })
            }
          />
          A marca não divulga a composição (dispensa as notas)
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          {LAYERS.map((layer) => (
            <div key={layer} className="grid content-start gap-2">
              <label
                htmlFor={`note-${layer}`}
                className="text-sm font-semibold text-neutral-900"
              >
                {LAYER_LABEL[layer]}
              </label>
              <ul className="flex flex-wrap gap-1.5">
                {notesOf(form, layer).map((note) => (
                  <li
                    key={note.termId}
                    className="inline-flex items-center gap-1 rounded-sm bg-neutral-50 py-1 pr-1 pl-2 text-sm text-neutral-900"
                  >
                    {name.get(note.termId)}
                    <button
                      type="button"
                      className="rounded-sm p-0.5 text-neutral-500 hover:text-neutral-900"
                      aria-label={`Tirar ${name.get(note.termId)} de ${LAYER_LABEL[layer]}`}
                      onClick={() =>
                        set({
                          notes: form.notes.filter(
                            (item) => item.termId !== note.termId,
                          ),
                        })
                      }
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              <SelectControl
                id={`note-${layer}`}
                controlClassName="field"
                value=""
                onChange={(event) => {
                  if (event.target.value)
                    set({
                      notes: [
                        ...form.notes,
                        { termId: event.target.value, layer },
                      ],
                    });
                }}
              >
                <option value="">Adicionar nota</option>
                {notes
                  .filter((term) => term.active && !used.has(term.id))
                  .map((term) => (
                    <option key={term.id} value={term.id}>
                      {term.name}
                    </option>
                  ))}
              </SelectControl>
            </div>
          ))}
        </div>

        <div className="grid gap-2">
          <h3 className="text-sm font-semibold text-neutral-900">
            Acordes (peso de 0 a 100)
          </h3>
          {form.accords.map((accord, index) => (
            <div key={accord.termId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-sm text-neutral-900">
                {name.get(accord.termId)}
              </span>
              <label className="sr-only" htmlFor={`accord-${accord.termId}`}>
                Peso de {name.get(accord.termId)}
              </label>
              <input
                id={`accord-${accord.termId}`}
                type="number"
                min={0}
                max={100}
                className="w-20"
                value={accord.weight}
                onChange={(event) =>
                  set({
                    accords: form.accords.map((item, position) =>
                      position === index
                        ? {
                            ...item,
                            weight: Math.min(
                              100,
                              Math.max(0, Number(event.target.value) || 0),
                            ),
                          }
                        : item,
                    ),
                  })
                }
              />
              <button
                type="button"
                className={cn(smallButton, 'px-2')}
                aria-label={`Tirar o acorde ${name.get(accord.termId)}`}
                onClick={() =>
                  set({
                    accords: form.accords.filter(
                      (item) => item.termId !== accord.termId,
                    ),
                  })
                }
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          ))}
          <label className="sr-only" htmlFor="accord-add">
            Adicionar acorde
          </label>
          <SelectControl
            id="accord-add"
            controlClassName="field"
            value=""
            onChange={(event) => {
              if (event.target.value)
                set({
                  accords: [
                    ...form.accords,
                    { termId: event.target.value, weight: 50 },
                  ],
                });
            }}
          >
            <option value="">Adicionar acorde</option>
            {accords
              .filter((term) => term.active && !used.has(term.id))
              .map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
          </SelectControl>
        </div>
      </Section>

      <Section
        title="Conteúdo editorial"
        hint="Opcional. Só aparece no site com a ficha aprovada."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {EDITORIAL_FIELDS.map(({ field, label, max, multiline }) => (
            <div
              key={field}
              className={cn('field', multiline && 'sm:col-span-2')}
            >
              <label htmlFor={`editorial-${field}`}>{label}</label>
              {multiline ? (
                <textarea
                  id={`editorial-${field}`}
                  rows={4}
                  maxLength={max}
                  value={form[field] ?? ''}
                  onChange={(event) => set({ [field]: event.target.value })}
                />
              ) : (
                <input
                  id={`editorial-${field}`}
                  maxLength={max}
                  value={form[field] ?? ''}
                  onChange={(event) => set({ [field]: event.target.value })}
                />
              )}
            </div>
          ))}
        </div>
        <div className="grid gap-2">
          <span className="text-sm font-semibold text-neutral-900">
            Cores de aura (até 3)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {form.auraColors.map((color, index) => (
              <span key={index} className="inline-flex items-center gap-1">
                <input
                  type="color"
                  aria-label={`Cor ${index + 1}`}
                  className="h-9 w-12 cursor-pointer rounded-sm border border-neutral-200"
                  value={color}
                  onChange={(event) =>
                    set({
                      auraColors: form.auraColors.map((item, position) =>
                        position === index ? event.target.value : item,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className={cn(smallButton, 'px-2')}
                  aria-label={`Tirar a cor ${index + 1}`}
                  onClick={() =>
                    set({
                      auraColors: form.auraColors.filter(
                        (_, position) => position !== index,
                      ),
                    })
                  }
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </span>
            ))}
            {form.auraColors.length < 3 && (
              <button
                type="button"
                className={smallButton}
                onClick={() =>
                  set({ auraColors: [...form.auraColors, '#c49a28'] })
                }
              >
                <Plus className="size-4" aria-hidden="true" />
                Adicionar cor
              </button>
            )}
          </div>
        </div>
      </Section>

      <Section
        title="Lembra"
        hint="Referências a outros perfumes. O tipo é obrigatório, e o site nunca diz que são iguais. Só aparecem no site quando a publicação de referências for liberada."
      >
        {form.references.map((reference, index) => (
          <div
            key={index}
            className="grid gap-2 rounded-md border border-neutral-100 p-3 sm:grid-cols-2"
          >
            <SelectField
              label="Tipo"
              value={reference.type}
              onChange={(event) =>
                setReference(index, {
                  type: event.target.value as ReferenceType | '',
                })
              }
            >
              <option value="">Escolha o tipo</option>
              {(
                Object.entries(REFERENCE_TYPE_LABEL) as [
                  ReferenceType,
                  string,
                ][]
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <div className="field">
              <label htmlFor={`ref-name-${index}`}>Perfume</label>
              <input
                id={`ref-name-${index}`}
                maxLength={120}
                value={reference.name}
                onChange={(event) =>
                  setReference(index, { name: event.target.value })
                }
              />
            </div>
            <div className="field">
              <label htmlFor={`ref-brand-${index}`}>Marca</label>
              <input
                id={`ref-brand-${index}`}
                maxLength={80}
                value={reference.brand ?? ''}
                onChange={(event) =>
                  setReference(index, { brand: event.target.value })
                }
              />
            </div>
            <div className="field">
              <label htmlFor={`ref-comment-${index}`}>Comentário</label>
              <input
                id={`ref-comment-${index}`}
                maxLength={300}
                value={reference.comment ?? ''}
                onChange={(event) =>
                  setReference(index, { comment: event.target.value })
                }
              />
            </div>
            <button
              type="button"
              className={cn(smallButton, 'justify-self-start')}
              onClick={() =>
                set({
                  references: form.references.filter(
                    (_, position) => position !== index,
                  ),
                })
              }
            >
              <X className="size-4" aria-hidden="true" />
              Tirar referência
            </button>
          </div>
        ))}
        {form.references.length < 10 && (
          <button
            type="button"
            className={cn(smallButton, 'justify-self-start')}
            onClick={() =>
              set({
                references: [
                  ...form.references,
                  { type: '', name: '', brand: null, comment: null },
                ],
              })
            }
          >
            <Plus className="size-4" aria-hidden="true" />
            Adicionar referência
          </button>
        )}
      </Section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {error && (
          <p className="form-error mr-auto" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="button button-secondary compact-button"
          onClick={() => router.push(`/produtos/${productId}`)}
        >
          Cancelar
        </button>
        <button
          type="submit"
          className="button button-primary compact-button"
          disabled={pending}
        >
          {pending ? 'Salvando…' : 'Salvar ficha'}
        </button>
      </div>
    </form>
  );
}
