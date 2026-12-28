import { describe, expect, it } from 'vitest';
import { fallbackErrorMessage, UNAVAILABLE_MESSAGE } from './api-error';

describe('fallbackErrorMessage', () => {
  it('avisa que o sistema está fora do ar em erro do servidor', () => {
    expect(fallbackErrorMessage(500)).toBe(UNAVAILABLE_MESSAGE);
    expect(fallbackErrorMessage(503)).toBe(UNAVAILABLE_MESSAGE);
  });

  it('mantém a mensagem geral nos outros erros', () => {
    expect(fallbackErrorMessage(400)).toBe(
      'Não foi possível concluir esta ação.',
    );
  });
});
