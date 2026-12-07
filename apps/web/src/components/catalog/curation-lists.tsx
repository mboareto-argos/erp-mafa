'use client';

import { FormEvent, useState } from 'react';
import { Pencil } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select-field';
import { notify } from '@/components/ui/toaster';
import {
  CONTEXT_GROUP_LABEL,
  TERM_KIND_LABEL,
  termsByKind,
  type ContextGroup,
  type OlfactoryTerm,
  type TermKind,
} from '@/lib/olfactory';
import { cn } from '@/lib/utils';
import { send, useSubmit } from './catalog-submit';

const KINDS = Object.keys(TERM_KIND_LABEL) as TermKind[];
const GROUPS = Object.entries(CONTEXT_GROUP_LABEL) as [ContextGroup, string][];

// Fase 2, PR-D (ADR-0019, item 4): a curadoria ajusta as listas sem
// migration. Termo não é apagado: é desativado.
export function CurationLists({ terms }: { terms: OlfactoryTerm[] }) {
  const [kind, setKind] = useState<TermKind>('family');
  const [editing, setEditing] = useState<string>();
  const { pending, error, run } = useSubmit(() => setEditing(undefined));
  const items = termsByKind(terms, kind);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (key: string) => String(data.get(key) ?? '').trim() || null;
    void run(async () => {
      await send('/api/catalog/olfactory-terms', 'POST', {
        kind,
        name: text('name') ?? '',
        description: text('description'),
        ...(kind === 'context' ? { groupCode: text('groupCode') } : {}),
        ...(kind === 'note' ? { color: text('color') } : {}),
      });
      notify.success('Termo criado', TERM_KIND_LABEL[kind]);
      form.reset();
    });
  }

  function update(term: OlfactoryTerm, body: object, done: string) {
    void run(async () => {
      await send(`/api/catalog/olfactory-terms/${term.id}`, 'PATCH', body);
      notify.success(done, term.name);
    });
  }

  function rename(event: FormEvent<HTMLFormElement>, term: OlfactoryTerm) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    update(
      term,
      {
        name: String(data.get('name') ?? '').trim(),
        description: String(data.get('description') ?? '').trim() || null,
      },
      'Termo salvo',
    );
  }

  return (
    <div className="grid gap-4">
      <div aria-label="Listas" className="flex flex-wrap gap-2">
        {KINDS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            className={cn(
              'rounded-sm border px-3 py-1.5 text-sm font-semibold',
              kind === value
                ? 'border-brand-accent bg-brand-accent-subtle text-neutral-900'
                : 'border-neutral-200 text-neutral-700',
            )}
            onClick={() => {
              setKind(value);
              setEditing(undefined);
            }}
          >
            {TERM_KIND_LABEL[value]}
          </button>
        ))}
      </div>

      <section className="grid gap-3 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6">
        <form
          key={kind}
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={create}
        >
          <div className="field">
            <label htmlFor="term-name">Novo termo</label>
            <input id="term-name" name="name" maxLength={80} required />
          </div>
          {kind === 'context' ? (
            <SelectField label="Grupo" name="groupCode" defaultValue="ocasiao">
              {GROUPS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          ) : (
            <div className="field">
              <label htmlFor="term-description">Descrição (opcional)</label>
              <input id="term-description" name="description" maxLength={300} />
            </div>
          )}
          <div className="flex items-end gap-2">
            {kind === 'note' && (
              <input
                type="color"
                name="color"
                aria-label="Cor da nota"
                defaultValue="#c49a28"
                className="h-10 w-12 cursor-pointer rounded-sm border border-neutral-200"
              />
            )}
            <button
              type="submit"
              className="button button-primary compact-button"
              disabled={pending}
            >
              Adicionar
            </button>
          </div>
        </form>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <ul className="divide-y divide-neutral-100">
          {items.map((term) => (
            <li key={term.id} className="py-3">
              {editing === term.id ? (
                <form
                  className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
                  onSubmit={(event) => rename(event, term)}
                >
                  <div className="field">
                    <label htmlFor={`name-${term.id}`}>Nome</label>
                    <input
                      id={`name-${term.id}`}
                      name="name"
                      maxLength={80}
                      defaultValue={term.name}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`description-${term.id}`}>Descrição</label>
                    <input
                      id={`description-${term.id}`}
                      name="description"
                      maxLength={300}
                      defaultValue={term.description ?? ''}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="button button-secondary compact-button"
                      onClick={() => setEditing(undefined)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="button button-primary compact-button"
                      disabled={pending}
                    >
                      Salvar
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  {term.color && (
                    <span
                      className="size-4 shrink-0 rounded-full border border-neutral-200"
                      style={{ backgroundColor: term.color }}
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        'font-semibold',
                        term.active ? 'text-neutral-900' : 'text-neutral-500',
                      )}
                    >
                      {term.name}
                      {term.groupCode && (
                        <span className="ml-2 text-xs font-normal text-neutral-500">
                          {CONTEXT_GROUP_LABEL[term.groupCode]}
                        </span>
                      )}
                      {!term.active && (
                        <span className="ml-2 rounded-sm bg-neutral-50 px-1.5 py-0.5 text-xs font-semibold text-neutral-700">
                          Desativado
                        </span>
                      )}
                    </p>
                    {term.description && (
                      <p className="text-sm text-neutral-500">
                        {term.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className={buttonVariants({
                      variant: 'tertiary',
                      size: 'sm',
                    })}
                    onClick={() => setEditing(term.id)}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                    Editar
                  </button>
                  <button
                    type="button"
                    className={buttonVariants({
                      variant: 'tertiary',
                      size: 'sm',
                    })}
                    disabled={pending}
                    onClick={() =>
                      update(
                        term,
                        { active: !term.active },
                        term.active ? 'Termo desativado' : 'Termo reativado',
                      )
                    }
                  >
                    {term.active ? 'Desativar' : 'Reativar'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
