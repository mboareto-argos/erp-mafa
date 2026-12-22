# Condições da InfinitePay: o que já sabemos e o que falta

Preparado em 11/12/2026 como roteiro de negociação e atualizado em 22/12/2026, quando o
proprietário informou as condições da conta que a MAFA já usa. As decisões estão no
[ADR-0024](../architecture/decisions/0024-infinitepay-como-provedor-de-pagamento.md).

## Respondido

| Assunto | Resposta | Fonte |
| --- | --- | --- |
| Conta | A MAFA já usa a InfinitePay | Proprietário, 22/12/2026 |
| Recebimento do cartão | 1 dia útil | Proprietário, 22/12/2026 |
| Pix | Cai na hora, sem taxa | Proprietário, 22/12/2026 |
| Taxas do cartão | 1x 4,20%; 2x 6,09%; 3x 7,01%; 4x 7,91%; 5x 8,80%; 6x 9,67%; 7x 12,59% | Tela "Parcelamento e taxas" do app, 22/12/2026 |
| Quem paga a taxa | A loja até 6x (escolha do proprietário); o cliente de 7x a 12x | Proprietário e documentação do Checkout |
| Limitar as parcelas | Não é possível: o checkout sempre oferece até 12x | Documentação do Checkout |
| Tarifa ou líquido no aviso e na consulta | Não vêm; o ERP usa a tabela acima | Documentação do Checkout |
| Assinatura do aviso, sandbox e estorno pela API | Não existem | Documentação do Checkout |

## A confirmar com pagamento real (PR-E)
Passo a passo no [roteiro de validação](validacao-infinitepay.md).

1. O Checkout Integrado está liberado na conta? **Sim**, com Pix real em 22/12/2026.
2. O aviso `settled` chega no cartão e no Pix? Quando? **Em aberto.** O tipo do evento vem em
   `event_type`. No estorno do Pix de 22/12/2026, nenhum aviso `refunded` foi registrado.
3. Um link vencido (`valid_until`) recusa o pagamento?
4. Numa venda de 7x ou mais, a loja recebe o valor cheio?
5. No estorno, a taxa volta para a loja? O ERP supõe que não: no cartão estornado antes de
   cair, a taxa fica como saldo negativo na conta "a liquidar".
6. Em que campo da resposta vem o link criado? O ERP aceita `url`, `link`, `checkout_url` e
   `payment_url`; se for outro, o erro mostra os nomes recebidos.

## A perguntar ao atendimento, se fizer falta
Nenhuma destas bloqueia o desenvolvimento:
- limite de valor por venda ou por mês nas vendas online;
- prazo e custo da contestação (chargeback) no cartão online;
- lista de endereços IP de origem dos avisos, como camada a mais de segurança.

## Se a InfinitePay deixar de servir
O segundo provedor é o **Mercado Pago** (Checkout Pro ou Checkout API). Ele tem aviso
assinado, sandbox e estorno pela API, com custo cerca de 50% maior no cenário da seção 5 do
plano. A troca fica restrita ao adaptador (ADR-0007).
