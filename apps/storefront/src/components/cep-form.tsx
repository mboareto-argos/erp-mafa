'use client';

import { useActionState, useId, useState } from 'react';
import { checkDelivery } from '@/app/actions';

export function CepForm() {
  const id = useId();
  const [state, action, pending] = useActionState(checkDelivery, null);
  const [cep, setCep] = useState('');
  return (
    <form action={action} className="cep">
      <label htmlFor={id}>Consulte o prazo para o seu CEP</label>
      <div className="cep-r">
        <input
          id={id}
          name="cep"
          inputMode="numeric"
          autoComplete="postal-code"
          placeholder="09000-000"
          maxLength={9}
          value={cep}
          aria-invalid={state?.tone === 'erro' || undefined}
          aria-describedby={`${id}-r`}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 8);
            setCep(
              digits.length > 5
                ? `${digits.slice(0, 5)}-${digits.slice(5)}`
                : digits,
            );
          }}
        />
        <button type="submit" className="btn line" disabled={pending}>
          {pending ? 'Consultando' : 'Consultar'}
        </button>
      </div>
      <p
        id={`${id}-r`}
        role="status"
        className={state && state.tone !== 'ok' ? 'cep-m bad' : 'cep-m'}
      >
        {!pending && state?.message}
      </p>
    </form>
  );
}
