// ADR-0023: dez tentativas em cerca de 24 horas. O atraso vale depois da
// n-ésima falha; a décima falha marca o evento como falho.
const RETRY_DELAYS_MINUTES = [1, 5, 15, 30, 60, 120, 240, 480, 480];
export const MAX_ATTEMPTS = RETRY_DELAYS_MINUTES.length + 1;

/** Próxima tentativa depois de `attempts` falhas, ou null se esgotou. */
export function nextAttemptAt(attempts: number, now: Date) {
  if (attempts >= MAX_ATTEMPTS) return null;
  const minutes = RETRY_DELAYS_MINUTES[attempts - 1];
  return new Date(now.getTime() + minutes * 60_000);
}
