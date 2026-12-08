import { describe, expect, it } from 'vitest';
import { localInputToIso } from './promotions';

describe('localInputToIso', () => {
  it('converte o horário local do campo para ISO', () => {
    const iso = localInputToIso('2026-12-10T10:30');
    expect(new Date(iso).getTime()).toBe(
      new Date(2026, 11, 10, 10, 30).getTime(),
    );
  });

  it('devolve vazio para campo vazio ou inválido', () => {
    expect(localInputToIso('')).toBe('');
    expect(localInputToIso('abc')).toBe('');
  });
});
