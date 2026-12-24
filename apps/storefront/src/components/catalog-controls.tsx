'use client';

import { useRouter } from 'next/navigation';
import {
  useOptimistic,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  catalogHref,
  MAX_QUERY,
  SORTS,
  toggle,
  type FilterGroup,
  type Selection,
} from '@/lib/catalog/filters';
import { Icon } from './icon';
import { Modal } from './modal';

// Busca, filtros e ordem. O estado é o endereço da página: aqui só se monta o
// próximo endereço, e o servidor devolve o resultado.
export function CatalogControls({
  selection,
  groups,
  examples,
  count,
  children,
}: {
  selection: Selection;
  groups: FilterGroup[];
  examples: string[];
  count: number;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useOptimistic(selection);
  const [open, setOpen] = useState(false);

  const go = (next: Selection) =>
    startTransition(() => {
      setCurrent(next);
      router.push(catalogHref(next), { scroll: false });
    });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = String(new FormData(event.currentTarget).get('q') ?? '');
    go({ ...current, query: query.trim() });
  };
  const clear = () => go({ ...current, filters: {} });

  const active = groups.flatMap(({ key, options }) =>
    options
      .filter(({ value }) => current.filters[key]?.includes(value))
      .map((option) => ({ key, ...option })),
  );
  const results = `${count} ${count === 1 ? 'resultado' : 'resultados'}`;

  const filters = groups.map(({ key, label, options }, i) => {
    const chosen = current.filters[key] ?? [];
    return (
      <details key={key} open={i < 3 || chosen.length > 0}>
        <summary>
          {label}
          {chosen.length > 0 && (
            <em>
              {chosen.length}
              <span className="sr"> em uso</span>
            </em>
          )}
        </summary>
        <div className="opts" role="group" aria-label={label}>
          {options.map(({ value, label: text }) => (
            <label key={value}>
              <input
                type="checkbox"
                checked={chosen.includes(value)}
                onChange={() => go(toggle(current, key, value))}
              />
              <span>{text}</span>
            </label>
          ))}
        </div>
      </details>
    );
  });

  return (
    <>
      {/* A chave refaz o campo quando a busca muda pelo endereço. */}
      <form
        key={selection.query}
        className="nl"
        role="search"
        action="/catalogo"
        onSubmit={submit}
      >
        <label className="sr" htmlFor="busca">
          Buscar fragrâncias
        </label>
        <Icon name="search" />
        <input
          id="busca"
          name="q"
          type="search"
          maxLength={MAX_QUERY}
          defaultValue={selection.query}
          placeholder="Ex.: fresco para trabalhar, até R$ 200"
          autoComplete="off"
        />
        <button type="submit" className="btn solid">
          Buscar
        </button>
      </form>
      <div className="ex" role="group" aria-label="Exemplos de busca">
        {examples.map((text) => (
          <button
            key={text}
            type="button"
            aria-pressed={current.query === text}
            onClick={() =>
              go({ ...current, query: current.query === text ? '' : text })
            }
          >
            {text}
          </button>
        ))}
      </div>

      <div className="cat">
        <aside className="filt" aria-label="Filtros">
          {filters}
        </aside>
        <div className="cat-r">
          <div className="bar">
            <button
              type="button"
              className="btn line fb"
              onClick={() => setOpen(true)}
            >
              <Icon name="filter" size={18} />
              Filtros{active.length > 0 && ` (${active.length})`}
            </button>
            <p role="status" className="cnt">
              {pending ? 'Atualizando' : results}
            </p>
            <label className="srt">
              <span>Ordenar</span>{' '}
              <select
                value={current.sort}
                onChange={(event) =>
                  go({ ...current, sort: event.target.value })
                }
              >
                {SORTS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {active.length > 0 && (
            <div className="ons">
              {active.map(({ key, value, label }) => (
                <button
                  key={`${key}-${value}`}
                  type="button"
                  aria-label={`Remover o filtro ${label}`}
                  onClick={() => go(toggle(current, key, value))}
                >
                  {label}
                  <Icon name="x" size={13} />
                </button>
              ))}
              <button type="button" className="lk" onClick={clear}>
                Limpar tudo
              </button>
            </div>
          )}
          <div className="res" aria-busy={pending}>
            {children}
          </div>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Filtros"
        className="sheet"
        footer={
          <>
            <button type="button" className="btn line" onClick={clear}>
              Limpar
            </button>
            <button
              type="button"
              className="btn solid"
              onClick={() => setOpen(false)}
            >
              Ver {results}
            </button>
          </>
        }
      >
        <div className="filt">{filters}</div>
      </Modal>
    </>
  );
}
