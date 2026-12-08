'use client';

import { useState } from 'react';
import { AppIcon } from '@/components/layout/app-icon';
import {
  INTEGRATION_SCOPES,
  scopeLabel,
  type IntegrationClientWithWebhook,
  type OutboxEventPage,
} from '@/lib/integrations';
import { IntegrationEvents } from './integration-events';

type IntegrationClient = IntegrationClientWithWebhook;

const dateTime = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    // Fuso da loja: servidor e navegador formatam igual (sem erro de hidratação).
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));

// Aba "Integrações" (ADR-0008; Fase 1, PR-D). Só aparece para quem tem
// manage_integrations. O segredo é mostrado uma única vez, logo após criar.
export function IntegrationSettings({
  initialClients,
  initialPublishReferences,
  initialEvents,
}: {
  initialClients: IntegrationClient[];
  initialPublishReferences: boolean;
  initialEvents?: OutboxEventPage;
}) {
  const [clients, setClients] = useState(initialClients);
  const [publishReferences, setPublishReferences] = useState(
    initialPublishReferences,
  );
  const [name, setName] = useState('Site MAFA Store');
  const [scopes, setScopes] = useState<string[]>(['catalog:read']);
  const [secret, setSecret] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<string>();
  // Webhook (D21): credencial em edição, endereço digitado e segredo novo,
  // mostrado uma vez.
  const [editingWebhook, setEditingWebhook] = useState<string>();
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState<string>();
  const [removingWebhook, setRemovingWebhook] = useState<string>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function call<T>(
    path: string,
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    body?: object,
  ) {
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(
        `/api/settings/integrations/${path.startsWith('settings') ? path : `clients${path}`}`,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: method === 'DELETE' ? undefined : JSON.stringify(body ?? {}),
        },
      );
      const payload = (await response.json()) as T & { message?: string };
      if (!response.ok)
        throw new Error(payload.message ?? 'Não foi possível salvar.');
      return payload;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível salvar.',
      );
      return undefined;
    } finally {
      setPending(false);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const created = await call<IntegrationClient & { credential: string }>(
      '',
      'POST',
      { name, channel: 'site', scopes },
    );
    if (!created) return;
    const { credential, ...client } = created;
    setClients((current) => [client, ...current]);
    setSecret(credential);
    setCopied(false);
  }

  async function revoke(id: string) {
    const revoked = await call<IntegrationClient>(`/${id}/revoke`, 'PATCH');
    setConfirming(undefined);
    if (revoked)
      setClients((current) =>
        current.map((item) => (item.id === id ? revoked : item)),
      );
  }

  async function saveWebhook(event: React.FormEvent, id: string) {
    event.preventDefault();
    const saved = await call<IntegrationClient & { webhookSecret: string }>(
      `/${id}/webhook`,
      'PUT',
      { url: webhookUrl },
    );
    if (!saved) return;
    const { webhookSecret: generated, ...client } = saved;
    setClients((current) =>
      current.map((item) => (item.id === id ? client : item)),
    );
    setEditingWebhook(undefined);
    setWebhookSecret(generated);
    setCopied(false);
  }

  async function removeWebhook(id: string) {
    const saved = await call<IntegrationClient>(`/${id}/webhook`, 'DELETE');
    setRemovingWebhook(undefined);
    if (saved)
      setClients((current) =>
        current.map((item) => (item.id === id ? saved : item)),
      );
  }

  // ADR-0019, item 6: referências a marcas de terceiros só saem no site com
  // esta liberação, que espera a validação jurídica.
  async function toggleReferences(next: boolean) {
    const saved = await call<{ publishOlfactoryReferences: boolean }>(
      'settings',
      'PATCH',
      { publishOlfactoryReferences: next },
    );
    if (saved) setPublishReferences(saved.publishOlfactoryReferences);
  }

  async function copy(value = secret) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
  }

  return (
    <div className="settings-company-stack">
      <section className="data-card settings-catalog-card">
        <div className="data-card-heading">
          <div>
            <h2>Nova credencial de canal</h2>
            <p>
              Permite que o site da loja converse com o ERP. Ela vê só o que os
              escopos liberam, nunca custo, margem ou fornecedor.
            </p>
          </div>
        </div>
        <form className="settings-integration-form" onSubmit={create}>
          <div className="field">
            <label htmlFor="integration-name">Nome</label>
            <input
              id="integration-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
              maxLength={80}
            />
          </div>
          <fieldset className="field">
            <legend>Escopos</legend>
            {INTEGRATION_SCOPES.map((scope) => (
              <label key={scope.id} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={scopes.includes(scope.id)}
                  onChange={(event) =>
                    setScopes((current) =>
                      event.target.checked
                        ? [...current, scope.id]
                        : current.filter((item) => item !== scope.id),
                    )
                  }
                />
                {scope.label} <code>{scope.id}</code>
              </label>
            ))}
          </fieldset>
          <button
            className="button button-primary compact-button"
            disabled={pending || scopes.length === 0}
          >
            <AppIcon name="plus" /> Criar credencial
          </button>
        </form>
        {secret && (
          <div className="integration-secret" role="status">
            <p>
              <strong>Copie agora.</strong> Esta credencial não será mostrada de
              novo. Guarde-a nas variáveis de ambiente do site.
            </p>
            <code>{secret}</code>
            <div className="settings-row-actions">
              <button
                className="button button-secondary compact-button"
                type="button"
                onClick={() => copy()}
              >
                {copied ? 'Copiada' : 'Copiar'}
              </button>
              <button
                className="button button-ghost compact-button"
                type="button"
                onClick={() => setSecret(undefined)}
              >
                Já guardei
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </section>
      <section className="data-card settings-catalog-card">
        <div className="data-card-heading">
          <div>
            <h2>O que o site mostra</h2>
            <p>
              O site recebe só produtos publicados e fichas olfativas aprovadas,
              sem custo, margem, fornecedor nem estoque.
            </p>
          </div>
        </div>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={publishReferences}
            disabled={pending}
            onChange={(event) => toggleReferences(event.target.checked)}
          />
          <span>
            <strong>Mostrar referências a outras marcas</strong>
            <small>
              Comparações com perfumes de outras marcas cadastradas nas fichas.
              Ligue só depois da validação jurídica.
            </small>
          </span>
        </label>
      </section>
      <section className="data-card settings-catalog-card">
        <div className="data-card-heading">
          <div>
            <h2>Credenciais</h2>
            <p>Revogar corta o acesso do canal na hora, sem afetar a equipe.</p>
          </div>
          <span className="settings-count">{clients.length}</span>
        </div>
        {webhookSecret && (
          <div className="integration-secret" role="status">
            <p>
              <strong>Copie agora.</strong> Este é o segredo que o site usa para
              conferir a assinatura dos avisos. Ele não será mostrado de novo;
              trocar o webhook gera outro.
            </p>
            <code>{webhookSecret}</code>
            <div className="settings-row-actions">
              <button
                className="button button-secondary compact-button"
                type="button"
                onClick={() => copy(webhookSecret)}
              >
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              <button
                className="button button-ghost compact-button"
                type="button"
                onClick={() => setWebhookSecret(undefined)}
              >
                Já guardei
              </button>
            </div>
          </div>
        )}
        <div className="settings-entity-list">
          {clients.length === 0 ? (
            <p className="inline-empty">Nenhuma credencial criada.</p>
          ) : (
            clients.map((client) => (
              <div key={client.id} className="settings-entity-row">
                <div>
                  <strong>{client.name}</strong>
                  <small>
                    <code>mfs_{client.prefix}_…</code> ·{' '}
                    {client.scopes.map(scopeLabel).join(', ')}
                  </small>
                  <small>
                    {client.revokedAt
                      ? `Revogada em ${dateTime(client.revokedAt)}`
                      : client.lastUsedAt
                        ? `Último uso em ${dateTime(client.lastUsedAt)}`
                        : 'Ainda não usada'}
                  </small>
                  {!client.revokedAt && (
                    <div className="integration-webhook">
                      <small>
                        {client.webhookUrl ? (
                          <>
                            Webhook: <code>{client.webhookUrl}</code>
                          </>
                        ) : (
                          'Sem webhook: o site não recebe avisos de pedidos e catálogo.'
                        )}
                      </small>
                      {editingWebhook === client.id ? (
                        <form
                          onSubmit={(event) => saveWebhook(event, client.id)}
                        >
                          <input
                            type="url"
                            aria-label="Endereço do webhook"
                            placeholder="https://site.exemplo/api/webhooks/erp"
                            value={webhookUrl}
                            onChange={(event) =>
                              setWebhookUrl(event.target.value)
                            }
                            required
                            maxLength={500}
                          />
                          <button
                            className="button button-primary compact-button"
                            disabled={pending}
                          >
                            Salvar
                          </button>
                          <button
                            className="button button-ghost compact-button"
                            type="button"
                            onClick={() => setEditingWebhook(undefined)}
                          >
                            Cancelar
                          </button>
                        </form>
                      ) : removingWebhook === client.id ? (
                        <div className="settings-row-actions">
                          <button
                            className="button button-primary compact-button"
                            type="button"
                            disabled={pending}
                            onClick={() => removeWebhook(client.id)}
                          >
                            Confirmar remoção
                          </button>
                          <button
                            className="button button-ghost compact-button"
                            type="button"
                            onClick={() => setRemovingWebhook(undefined)}
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="settings-row-actions">
                          <button
                            className="button button-secondary compact-button"
                            type="button"
                            onClick={() => {
                              setEditingWebhook(client.id);
                              setWebhookUrl(client.webhookUrl ?? '');
                            }}
                          >
                            {client.webhookUrl
                              ? 'Trocar webhook'
                              : 'Configurar webhook'}
                          </button>
                          {client.webhookUrl && (
                            <button
                              className="button button-ghost compact-button"
                              type="button"
                              onClick={() => setRemovingWebhook(client.id)}
                            >
                              Remover webhook
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {!client.revokedAt && (
                  <div className="settings-row-actions">
                    {confirming === client.id ? (
                      <>
                        <button
                          className="button button-primary compact-button"
                          type="button"
                          onClick={() => revoke(client.id)}
                          disabled={pending}
                        >
                          Confirmar revogação
                        </button>
                        <button
                          className="button button-ghost compact-button"
                          type="button"
                          onClick={() => setConfirming(undefined)}
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button
                        className="button button-secondary compact-button"
                        type="button"
                        onClick={() => setConfirming(client.id)}
                      >
                        Revogar
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
      {initialEvents && <IntegrationEvents initialPage={initialEvents} />}
    </div>
  );
}
