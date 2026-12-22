'use client';

import { FormEvent, useState } from 'react';

export type PaymentGatewayConfig = {
  ready: boolean;
  account: {
    handle: string | null;
    hasApiKey: boolean;
    settlementAccountId: string;
    toSettleAccountName: string | null;
    feeSchedule: { credit_card: Record<string, { rate: number }> };
    maxInstallments: number;
    active: boolean;
  } | null;
};
export type SettlementAccount = {
  id: string;
  name: string;
  status: string;
  kind?: 'store' | 'owner';
};

// Tela "Parcelamento e taxas" do app, 22/12/2026 (ADR-0024). Só o ponto de
// partida: vale o que o proprietário salvar.
const DEFAULT_RATES = ['4,20', '6,09', '7,01', '7,91', '8,80', '9,67'];
const toText = (rate: number) => rate.toFixed(2).replace('.', ',');
const toRate = (text: string) =>
  /^\d{1,2}([.,]\d{1,2})?$/.test(text.trim())
    ? Number(text.trim().replace(',', '.'))
    : null;

// Fase 4, PR-D (ADR-0024): só para quem tem manage_integrations. A chave é
// enviada uma vez e nunca volta para a tela.
export function PaymentGatewaySettings({
  initialConfig,
  accounts,
}: {
  initialConfig: PaymentGatewayConfig;
  accounts: SettlementAccount[];
}) {
  const [config, setConfig] = useState(initialConfig);
  const saved = config.account;
  const choices = accounts.filter(
    (account) =>
      account.status === 'active' &&
      account.kind !== 'owner' &&
      account.name !== saved?.toSettleAccountName,
  );
  const [handle, setHandle] = useState(saved?.handle ?? '');
  const [apiKey, setApiKey] = useState('');
  const [accountId, setAccountId] = useState(saved?.settlementAccountId ?? '');
  const [active, setActive] = useState(saved?.active ?? true);
  const [rates, setRates] = useState(() =>
    DEFAULT_RATES.map((fallback, index) => {
      const rate = saved?.feeSchedule.credit_card[String(index + 1)]?.rate;
      return rate === undefined ? fallback : toText(rate);
    }),
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setMessage(undefined);
    const installmentRates = rates.map(toRate);
    if (installmentRates.some((rate) => rate === null))
      return setError('Informe a taxa de cada parcela, como 4,20.');
    setPending(true);
    try {
      const response = await fetch(
        '/api/settings/payment-gateway/infinitepay',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            handle,
            ...(apiKey ? { apiKey } : {}),
            settlementAccountId: accountId,
            installmentRates,
            active,
          }),
        },
      );
      const result = (await response.json()) as PaymentGatewayConfig & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(result.message ?? 'Não foi possível salvar.');
      setConfig(result);
      setApiKey('');
      setMessage('Pagamento online salvo.');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Não foi possível salvar.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="data-card settings-company-card">
      <form
        className="settings-company-form"
        onSubmit={submit}
        autoComplete="off"
      >
        <section className="wizard-form-section">
          <h3>Pagamento online (InfinitePay)</h3>
          <p className="section-description">
            O cliente do site paga na página da InfinitePay, por Pix ou cartão.
            O pedido é confirmado sozinho quando ela aprova.
          </p>
          {!config.ready && (
            <p className="form-error" role="status">
              Falta a variável API_PUBLIC_URL na API. Sem ela, o site não
              consegue cobrar.
            </p>
          )}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="gateway-handle">InfiniteTag</label>
              <input
                id="gateway-handle"
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                placeholder="sua-loja, sem o $"
                maxLength={61}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="gateway-key">Chave da API</label>
              <input
                id="gateway-key"
                type="password"
                autoComplete="new-password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={saved?.hasApiKey ? 'Já cadastrada' : ''}
                minLength={8}
                maxLength={200}
                required={!saved?.hasApiKey}
              />
              <small>
                {saved?.hasApiKey
                  ? 'Preencha só para trocar. A chave atual não é mostrada.'
                  : 'Crie a chave na InfinitePay. Depois de salva, não é mostrada.'}
              </small>
            </div>
            <div className="field">
              <label htmlFor="gateway-account">
                Conta que recebe o dinheiro
              </label>
              <select
                id="gateway-account"
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                required
              >
                <option value="">Escolha a conta</option>
                {choices.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
              <small>
                {saved?.toSettleAccountName
                  ? `Até o dinheiro cair, o valor fica em "${saved.toSettleAccountName}".`
                  : 'Até o dinheiro cair, o valor fica numa conta "InfinitePay a liquidar", criada ao salvar.'}
              </small>
            </div>
          </div>
        </section>
        <section className="wizard-form-section">
          <h3>Taxas do cartão</h3>
          <p className="section-description">
            Até 6x sem juros, com a taxa paga pela loja. Copie da tela
            Parcelamento e taxas do app e atualize se ela mudar. O Pix não tem
            taxa.
          </p>
          <div className="form-grid gateway-rates">
            {rates.map((rate, index) => (
              <div className="field" key={index}>
                <label htmlFor={`gateway-rate-${index + 1}`}>
                  {index + 1}x (%)
                </label>
                <input
                  id={`gateway-rate-${index + 1}`}
                  inputMode="decimal"
                  value={rate}
                  onChange={(event) =>
                    setRates((current) =>
                      current.map((item, position) =>
                        position === index ? event.target.value : item,
                      ),
                    )
                  }
                  required
                />
              </div>
            ))}
          </div>
        </section>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
          />
          <span>
            <strong>Aceitar pagamento online</strong>
            <small>
              Desligado, o site não cria novas cobranças. As que já existem
              continuam sendo confirmadas.
            </small>
          </span>
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="form-success" role="status">
            {message}
          </p>
        )}
        <div className="wizard-actions">
          <button
            className="button button-primary compact-button"
            disabled={pending}
          >
            {pending ? 'Salvando…' : 'Salvar pagamento online'}
          </button>
        </div>
      </form>
    </section>
  );
}
