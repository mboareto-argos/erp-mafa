'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

// Envio dos formulários do catálogo pelo BFF, com o erro da API em português
// e recarga da página (dados do servidor) ao terminar.
export async function send(url: string, method: string, body?: unknown) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as {
    message?: string;
  };
  if (!response.ok)
    throw new Error(result.message ?? 'Não foi possível salvar.');
  return result;
}

export function useSubmit(onDone: () => void) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError(undefined);
    try {
      await action();
      onDone();
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Não foi possível salvar.',
      );
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run };
}
