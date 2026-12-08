import { MAX_ATTEMPTS, nextAttemptAt } from './retry-policy';

describe('política de novas tentativas (ADR-0023)', () => {
  const now = new Date('2026-12-08T12:00:00Z');

  it('espera cada vez mais e cabe em cerca de 24 horas', () => {
    expect(nextAttemptAt(1, now)?.toISOString()).toBe(
      '2026-12-08T12:01:00.000Z',
    );
    expect(nextAttemptAt(2, now)?.toISOString()).toBe(
      '2026-12-08T12:05:00.000Z',
    );
    let total = 0;
    for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++)
      total += nextAttemptAt(attempt, now)!.getTime() - now.getTime();
    expect(total / 3_600_000).toBeGreaterThan(23);
    expect(total / 3_600_000).toBeLessThanOrEqual(24);
  });

  it('para na décima tentativa', () => {
    expect(MAX_ATTEMPTS).toBe(10);
    expect(nextAttemptAt(10, now)).toBeNull();
  });
});
