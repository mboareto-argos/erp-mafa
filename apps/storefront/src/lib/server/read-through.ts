import 'server-only';

// ADR-0025, item 25: o cache do Next devolve o valor vencido enquanto renova
// em segundo plano. Num site com poucas visitas, isso mostraria um preço de
// horas atrás. Aqui, valor vencido é buscado de novo na hora; se o ERP não
// responder, vale o último que se conhece.
export const CATALOG_TTL_SECONDS = 600;
const COOLDOWN_MS = 30_000;

export type Entry<T> = { value: T; fetchedAt: number; staleAt: number };

/** `changesAt`: datas em que o valor muda sozinho (fim de uma promoção). */
export function entry<T>(
  value: T,
  now: number,
  changesAt: (string | null)[] = [],
): Entry<T> {
  const next = changesAt
    .flatMap((date) => (date ? [Date.parse(date)] : []))
    .filter((time) => time > now);
  return {
    value,
    fetchedAt: now,
    staleAt: Math.min(now + CATALOG_TTL_SECONDS * 1000, ...next),
  };
}

export function createReadThrough(log: (error: unknown) => void) {
  // Com o ERP fora do ar, cada visita esperaria o tempo limite. Depois de uma
  // falha, esta instância usa o valor conhecido por 30 segundos.
  let retryAt = 0;

  return async function readThrough<T>(
    cached: () => Promise<Entry<T>>,
    fresh: () => Promise<Entry<T>>,
    clock: () => number = Date.now,
  ): Promise<T> {
    const known = await cached();
    const now = clock();
    if (now < known.staleAt || now < retryAt) return known.value;
    try {
      return (await fresh()).value;
    } catch (error) {
      retryAt = clock() + COOLDOWN_MS;
      log(error);
      return known.value;
    }
  };
}
