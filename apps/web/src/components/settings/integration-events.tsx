'use client';

import { useState } from 'react';
import {
  EVENT_STATUS_FILTERS,
  eventStatusLabel,
  eventSummary,
  type OutboxEvent,
  type OutboxEventPage,
  type OutboxEventStatus,
} from '@/lib/integrations';

const dateTime = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    // Fuso da loja: servidor e navegador formatam igual (sem erro de hidratação).
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));

// Fase 3, PR-H (ADR-0013, item 2): eventos enviados ao site. O falho fica
// visível aqui, com o último erro, e pode voltar para a fila.
export function IntegrationEvents({
  initialPage,
}: {
  initialPage: OutboxEventPage;
}) {
  const [status, setStatus] = useState<OutboxEventStatus>('failed');
  const [page, setPage] = useState(initialPage);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function load(next: OutboxEventStatus, pageNumber = 1) {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(
        `/api/settings/integrations/events?status=${next}&page=${pageNumber}`,
      );
      const payload = (await response.json()) as OutboxEventPage & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(payload.message ?? 'Não foi possível carregar.');
      setStatus(next);
      setPage(payload);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível carregar.',
      );
    } finally {
      setPending(false);
    }
  }

  async function retry(event: OutboxEvent) {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(
        `/api/settings/integrations/events/${event.id}/retry`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' } },
      );
      const payload = (await response.json()) as { message?: string };
      if (!response.ok)
        throw new Error(payload.message ?? 'Não foi possível reenviar.');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível reenviar.',
      );
      setPending(false);
      return;
    }
    await load(status, page.page);
  }

  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));

  return (
    <section className="data-card settings-catalog-card">
      <div className="data-card-heading">
        <div>
          <h2>Eventos enviados ao site</h2>
          <p>
            Pedidos e catálogo avisam o site pelo webhook. Sem resposta, o ERP
            tenta de novo por cerca de 24 horas antes de marcar como falho.
          </p>
        </div>
        <span className="settings-count">{page.counts.failed}</span>
      </div>
      <div
        className="integration-events-filters"
        role="group"
        aria-label="Filtrar eventos"
      >
        {EVENT_STATUS_FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className={`button compact-button ${
              status === filter.id ? 'button-primary' : 'button-secondary'
            }`}
            aria-pressed={status === filter.id}
            disabled={pending}
            onClick={() => load(filter.id)}
          >
            {filter.label} ({page.counts[filter.id]})
          </button>
        ))}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="settings-entity-list">
        {page.items.length === 0 ? (
          <p className="inline-empty">Nenhum evento neste estado.</p>
        ) : (
          page.items.map((event) => (
            <div key={event.id} className="settings-entity-row">
              <div>
                <strong>{eventSummary(event)}</strong>
                <small>
                  <span className={`status-badge ${event.status}`}>
                    {eventStatusLabel(event.status)}
                  </span>{' '}
                  {event.integrationClient.name} · criado em{' '}
                  {dateTime(event.createdAt)} · {event.attempts}{' '}
                  {event.attempts === 1 ? 'tentativa' : 'tentativas'}
                </small>
                {event.status === 'pending' && event.attempts > 0 && (
                  <small>
                    Próxima tentativa {dateTime(event.nextAttemptAt)}
                  </small>
                )}
                {event.lastError && event.status !== 'delivered' && (
                  <small className="integration-event-error">
                    {event.lastError}
                  </small>
                )}
              </div>
              {event.status === 'failed' && (
                <div className="settings-row-actions">
                  <button
                    className="button button-secondary compact-button"
                    type="button"
                    disabled={pending}
                    onClick={() => retry(event)}
                  >
                    Reenviar
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
      {pages > 1 && (
        <div className="settings-row-actions">
          <button
            className="button button-ghost compact-button"
            type="button"
            disabled={pending || page.page <= 1}
            onClick={() => load(status, page.page - 1)}
          >
            Anterior
          </button>
          <small>
            Página {page.page} de {pages}
          </small>
          <button
            className="button button-ghost compact-button"
            type="button"
            disabled={pending || page.page >= pages}
            onClick={() => load(status, page.page + 1)}
          >
            Próxima
          </button>
        </div>
      )}
    </section>
  );
}
