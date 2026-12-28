export const UNAVAILABLE_MESSAGE =
  'O sistema está fora do ar no momento. Tente de novo em alguns minutos.';

/** Mensagem para uma resposta da API que não trouxe a sua própria. */
export function fallbackErrorMessage(status: number): string {
  return status >= 500
    ? UNAVAILABLE_MESSAGE
    : 'Não foi possível concluir esta ação.';
}
