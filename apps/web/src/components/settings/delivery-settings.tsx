'use client';

import { FormEvent, useState } from 'react';
import { CurrencyInput } from '@/components/ui/currency-input';

export type DeliveryArea = {
  city: string;
  state: string;
  cepStart: string;
  cepEnd: string;
};

export type DeliverySettingsValue = {
  minDays: number;
  maxDays: number;
  logisticsCost: string;
  /** Fase 3, PR-D (D13, D14). */
  reservationMinutes: number;
  maxPerOrder: number;
  areas: DeliveryArea[];
};

const formatCep = (value: string) => {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return digits.length > 5
    ? `${digits.slice(0, 5)}-${digits.slice(5)}`
    : digits;
};

type Row = DeliveryArea & { key: number };

// Fase 3, PR-B (ADR-0011; D15, D20): entrega grátis na área atendida. O
// prazo e as cidades aparecem para o cliente no site; o custo logístico
// estimado só entra na margem do preço do site e nunca sai no canal.
export function DeliverySettings({
  settings,
  canManage,
}: {
  settings: DeliverySettingsValue;
  canManage: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    settings.areas.map((area, key) => ({
      ...area,
      cepStart: formatCep(area.cepStart),
      cepEnd: formatCep(area.cepEnd),
      key,
    })),
  );
  const [nextKey, setNextKey] = useState(settings.areas.length);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const update = (key: number, field: keyof DeliveryArea, value: string) =>
    setRows((current) =>
      current.map((row) =>
        row.key === key
          ? {
              ...row,
              [field]:
                field === 'cepStart' || field === 'cepEnd'
                  ? formatCep(value)
                  : field === 'state'
                    ? value.toUpperCase().slice(0, 2)
                    : value,
            }
          : row,
      ),
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    setMessage(undefined);
    const data = new FormData(event.currentTarget);
    const body = {
      minDays: Number(data.get('minDays')),
      maxDays: Number(data.get('maxDays')),
      logisticsCost: String(data.get('logisticsCost') || '0'),
      reservationMinutes: Number(data.get('reservationMinutes')),
      maxPerOrder: Number(data.get('maxPerOrder')),
      areas: rows.map(({ city, state, cepStart, cepEnd }) => ({
        city,
        state,
        cepStart,
        cepEnd,
      })),
    };
    try {
      const response = await fetch('/api/settings/delivery/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as { message?: string };
      if (!response.ok)
        throw new Error(
          result.message ??
            'Não foi possível salvar a configuração de entrega.',
        );
      setMessage('Configuração de entrega salva.');
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível salvar a configuração de entrega.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="settings-company-form" onSubmit={submit} noValidate>
      <section className="wizard-form-section">
        <h3>Entrega</h3>
        <p className="section-description">
          A entrega é grátis para o cliente dentro da área atendida. O site
          mostra o prazo e recusa CEP fora das faixas abaixo.
        </p>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="delivery-min">Prazo mínimo (dias úteis)</label>
            <input
              id="delivery-min"
              name="minDays"
              type="number"
              min="1"
              max="60"
              step="1"
              defaultValue={settings.minDays}
              required
              disabled={!canManage}
            />
          </div>
          <div className="field">
            <label htmlFor="delivery-max">Prazo máximo (dias úteis)</label>
            <input
              id="delivery-max"
              name="maxDays"
              type="number"
              min="1"
              max="90"
              step="1"
              defaultValue={settings.maxDays}
              required
              disabled={!canManage}
            />
          </div>
          <CurrencyInput
            label="Custo estimado por pedido"
            name="logisticsCost"
            defaultValue={settings.logisticsCost}
            min={0}
            disabled={!canManage}
            hint="Transporte e embalagem. Só entra na margem do preço do site; o cliente não vê."
          />
        </div>
      </section>

      <section className="wizard-form-section">
        <h3>Pedido do site</h3>
        <p className="section-description">
          O pedido não pago segura o estoque por pouco tempo; depois, a peça
          volta a ficar livre sozinha.
        </p>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="site-reservation">
              Reserva do pedido não pago (minutos)
            </label>
            <input
              id="site-reservation"
              name="reservationMinutes"
              type="number"
              min="5"
              max="1440"
              step="1"
              defaultValue={settings.reservationMinutes}
              required
              disabled={!canManage}
            />
          </div>
          <div className="field">
            <label htmlFor="site-max">Limite por variação em cada pedido</label>
            <input
              id="site-max"
              name="maxPerOrder"
              type="number"
              min="1"
              max="99"
              step="1"
              defaultValue={settings.maxPerOrder}
              required
              disabled={!canManage}
            />
          </div>
        </div>
      </section>

      <section className="wizard-form-section">
        <h3>Área atendida</h3>
        <p className="section-description">
          Faixas de CEP por cidade. As faixas não podem se sobrepor.
        </p>
        {rows.length === 0 ? (
          <p className="text-sm text-neutral-500">
            Nenhuma faixa cadastrada: o site não aceita nenhum CEP.
          </p>
        ) : (
          <ul className="grid gap-2">
            {rows.map((row, index) => (
              <li
                key={row.key}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 rounded-md border border-neutral-100 p-3"
              >
                <div className="field col-span-2">
                  <label htmlFor={`area-city-${row.key}`}>Cidade</label>
                  <input
                    id={`area-city-${row.key}`}
                    value={row.city}
                    onChange={(event) =>
                      update(row.key, 'city', event.target.value)
                    }
                    maxLength={80}
                    required
                    disabled={!canManage}
                  />
                </div>
                <div className="field w-20">
                  <label htmlFor={`area-state-${row.key}`}>UF</label>
                  <input
                    id={`area-state-${row.key}`}
                    value={row.state}
                    onChange={(event) =>
                      update(row.key, 'state', event.target.value)
                    }
                    maxLength={2}
                    required
                    disabled={!canManage}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`area-start-${row.key}`}>CEP inicial</label>
                  <input
                    id={`area-start-${row.key}`}
                    inputMode="numeric"
                    value={row.cepStart}
                    onChange={(event) =>
                      update(row.key, 'cepStart', event.target.value)
                    }
                    placeholder="00000-000"
                    required
                    disabled={!canManage}
                  />
                </div>
                <div className="field">
                  <label htmlFor={`area-end-${row.key}`}>CEP final</label>
                  <input
                    id={`area-end-${row.key}`}
                    inputMode="numeric"
                    value={row.cepEnd}
                    onChange={(event) =>
                      update(row.key, 'cepEnd', event.target.value)
                    }
                    placeholder="00000-000"
                    required
                    disabled={!canManage}
                  />
                </div>
                {canManage && (
                  <button
                    type="button"
                    className="button button-tertiary compact-button"
                    aria-label={`Remover a faixa ${index + 1}${row.city ? ` (${row.city})` : ''}`}
                    onClick={() =>
                      setRows((current) =>
                        current.filter((item) => item.key !== row.key),
                      )
                    }
                  >
                    Remover
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && (
          <button
            type="button"
            className="button button-secondary compact-button justify-self-start"
            onClick={() => {
              setRows((current) => [
                ...current,
                {
                  city: '',
                  state: 'SP',
                  cepStart: '',
                  cepEnd: '',
                  key: nextKey,
                },
              ]);
              setNextKey((key) => key + 1);
            }}
          >
            Adicionar faixa
          </button>
        )}
      </section>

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
      {canManage && (
        <div className="wizard-actions">
          <button
            className="button button-primary compact-button"
            disabled={pending}
          >
            {pending ? 'Salvando…' : 'Salvar entrega'}
          </button>
        </div>
      )}
    </form>
  );
}
