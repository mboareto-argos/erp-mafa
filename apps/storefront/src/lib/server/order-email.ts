import 'server-only';
import type { OrderStatus } from '@/generated/prisma/client';
import { brl } from '@/lib/catalog/model';
import type { OrderItem } from '@/lib/order';

// Textos dos e-mails do pedido (D35). Nunca trazem nome, endereço, CPF nem
// telefone (ADR-0025, item 3).
export type EmailKind =
  'recebido' | 'pago' | 'enviado' | 'entregue' | 'cancelado';

export function emailKind(status: OrderStatus): EmailKind | null {
  switch (status) {
    case 'awaiting_payment':
      return 'recebido';
    case 'paid':
    case 'preparing':
      return 'pago';
    case 'shipped':
      return 'enviado';
    case 'delivered':
      return 'entregue';
    case 'cancelled':
      return 'cancelado';
    default:
      return null;
  }
}

type EmailOrder = {
  number: number;
  items: OrderItem[];
  total: string;
  expiresAt: Date | null;
  paidAt: Date | null;
};

const time = (date: Date) =>
  date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });

function content(kind: EmailKind, order: EmailOrder) {
  const n = order.number;
  switch (kind) {
    case 'recebido':
      return {
        subject: `Pedido ${n} recebido`,
        title: 'Recebemos o seu pedido',
        text: order.expiresAt
          ? `O pedido fica reservado até as ${time(order.expiresAt)}. Se ainda não pagou, abra o pedido para concluir o pagamento.`
          : 'Se ainda não pagou, abra o pedido para concluir o pagamento.',
        action: 'Ver o pedido',
      };
    case 'pago':
      return {
        subject: `Pagamento do pedido ${n} confirmado`,
        title: 'Pagamento confirmado',
        text: 'Agora separamos e conferimos cada item. O prazo de entrega começou a contar.',
        action: 'Acompanhar o pedido',
      };
    case 'enviado':
      return {
        subject: `Pedido ${n} a caminho`,
        title: 'O seu pedido saiu para entrega',
        text: 'Avisamos por aqui quando ele for entregue.',
        action: 'Acompanhar o pedido',
      };
    case 'entregue':
      return {
        subject: `Pedido ${n} entregue`,
        title: 'O seu pedido foi entregue',
        text: 'Esperamos que goste. Se algo não estiver certo, fale com a gente.',
        action: 'Ver o pedido',
      };
    case 'cancelado':
      return {
        subject: `Pedido ${n} cancelado`,
        title: 'O seu pedido foi cancelado',
        text: order.paidAt
          ? 'Se você tem dúvida sobre o reembolso, fale com a gente.'
          : 'O pagamento não foi confirmado dentro do prazo ou o pedido foi cancelado antes de ser pago. Se ainda quiser os produtos, é só fazer um pedido novo.',
        action: 'Ver o pedido',
      };
  }
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );

export function orderEmail(kind: EmailKind, order: EmailOrder, link: string) {
  const { subject, title, text, action } = content(kind, order);
  const lines = order.items.map((item) => ({
    label: `${item.quantity}x ${[item.name, item.detail].filter(Boolean).join(', ')}`,
    price: brl(Number(item.unitPrice) * item.quantity),
  }));
  const total = brl(order.total);
  const footer = 'Você recebeu este e-mail porque fez um pedido na MAFA Store.';
  const cell = 'padding:10px 0;border-bottom:1px solid #ddd3c2;';
  return {
    subject: `${subject} | MAFA Store`,
    text: [
      title,
      '',
      text,
      '',
      `Pedido ${order.number}`,
      ...lines.map(({ label, price }) => `${label}: ${price}`),
      `Total: ${total}`,
      '',
      `${action}: ${link}`,
      '',
      footer,
    ].join('\n'),
    html: `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f5f0e8;color:#1a1a1a;font-family:Arial,sans-serif;font-size:16px;line-height:1.6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#12100d;color:#f5f0e8;padding:22px 28px;font-family:Georgia,serif;font-size:22px"><span style="color:#c49a28">MAFA</span> Store</td></tr>
<tr><td style="background:#fbf8f3;padding:28px">
<h1 style="margin:0 0 12px;font-family:Georgia,serif;font-weight:400;font-size:28px;line-height:1.2">${escape(title)}</h1>
<p style="margin:0 0 20px">${escape(text)}</p>
<p style="margin:0 0 6px"><strong>Pedido ${order.number}</strong></p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${lines.map(({ label, price }) => `<tr><td style="${cell}">${escape(label)}</td><td align="right" style="${cell}white-space:nowrap">${escape(price)}</td></tr>`).join('\n')}
<tr><td style="padding:12px 0"><strong>Total</strong></td><td align="right" style="padding:12px 0"><strong>${escape(total)}</strong></td></tr>
</table>
<p style="margin:20px 0 0"><a href="${escape(link)}" style="display:inline-block;background:#c49a28;color:#12100d;padding:14px 24px;text-decoration:none;font-weight:bold">${escape(action)}</a></p>
</td></tr>
<tr><td style="padding:18px 28px;color:#645b4e;font-size:13px">${escape(footer)}</td></tr>
</table></td></tr></table></body></html>`,
  };
}
