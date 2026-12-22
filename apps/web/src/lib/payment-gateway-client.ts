/** Ação da equipe num pagamento do provedor; lança a mensagem da API. */
export async function runPaymentAction(
  paymentId: string,
  action: 'settle' | 'confirm-refund',
) {
  const response = await fetch(
    `/api/payment-gateway/payments/${paymentId}/${action}`,
    { method: 'POST' },
  );
  const result = (await response.json().catch(() => ({}))) as {
    message?: string;
  };
  if (!response.ok)
    throw new Error(result.message ?? 'Não foi possível salvar.');
}
