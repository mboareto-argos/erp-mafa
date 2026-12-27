'use server';

import { getDelivery } from '@/lib/server/catalog';
import { logFailure } from '@/lib/server/log';
import { allowed } from '@/lib/server/shop';
import { businessDays } from '@/lib/catalog/model';

export type DeliveryState = {
  tone: 'ok' | 'fora' | 'erro';
  message: string;
} | null;

/** Prazo por CEP. O CEP vai no corpo do pedido, nunca no endereço nem no log. */
export async function checkDelivery(
  _previous: DeliveryState,
  form: FormData,
): Promise<DeliveryState> {
  const cep = String(form.get('cep') ?? '').replace(/\D/g, '');
  if (!/^\d{8}$/.test(cep))
    return { tone: 'erro', message: 'Digite o CEP com 8 números.' };
  if (!(await allowed('cep')))
    return {
      tone: 'erro',
      message: 'Muitas consultas em pouco tempo. Tente de novo mais tarde.',
    };
  try {
    const result = await getDelivery(cep);
    if (!result.served)
      return {
        tone: 'fora',
        message:
          'Ainda não entregamos neste CEP. Hoje atendemos a região do ABC Paulista.',
      };
    return {
      tone: 'ok',
      message: `Entregamos${result.city ? ` em ${result.city}` : ' neste CEP'}, sem custo de entrega. Prazo de ${businessDays(result)} depois da confirmação do pagamento. Produto por encomenda leva mais tempo.`,
    };
  } catch (error) {
    logFailure('consulta_de_prazo', error);
    return {
      tone: 'erro',
      message: 'Não deu para consultar agora. Tente de novo em instantes.',
    };
  }
}
