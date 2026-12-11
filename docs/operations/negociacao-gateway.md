# Roteiro de negociação do gateway de pagamento

Preparado em 11/12/2026 para a Fase 4 (decisão D23 do plano, em
`docs/architecture/ecommerce-integration.md`, seção 6). O objetivo é ter **por escrito** as
condições que a tabela pública não garante, antes de escrever o código do PR-B.

## Como usar
1. Envie a mensagem abaixo ao atendimento comercial da InfinitePay, pelo app ou pelo canal de
   vendas online. Peça a resposta por e-mail ou num documento, não só no chat.
2. Guarde a resposta junto com a data. Ela vira a fonte do ADR-0024.
3. Se alguma resposta contrariar o plano (marcado com ⚠ abaixo), o plano volta para
   revisão antes do PR-B.

## Mensagem para a InfinitePay

> Olá! Tenho uma loja de perfumaria e vou integrar o **Checkout Integrado** (link de
> pagamento por API) à minha loja virtual própria. Antes de começar, preciso destas
> condições por escrito, para a minha conta:
>
> **Taxas e recebimento**
> 1. Quais as taxas para o Checkout Integrado em Pix, crédito à vista e crédito de 2x a 12x,
>    no plano de recebimento em 1 dia útil? São as mesmas da tabela de Link de Pagamento?
> 2. O plano de 1 dia útil vale para a minha conta desde a primeira venda, ou há prazo
>    inicial maior para conta nova?
> 3. Existe taxa fixa por transação, mensalidade ou valor mínimo de faturamento?
> 4. O plano de recebimento é o mesmo para a maquininha e para as vendas online, ou posso
>    escolher separado?
> 5. O Pix continua sem taxa nas vendas pelo Checkout Integrado? Existe limite de valor ou de
>    quantidade?
>
> **Parcelamento**
> 6. No parcelamento pelo checkout, quem paga os juros: a loja (taxa da tabela) ou o
>    cliente? Posso limitar o parcelamento a até 3x?
>
> **Estorno e contestação**
> 7. No estorno total ou parcial, a taxa da venda é devolvida? Há tarifa de estorno?
> 8. Existe estorno pela API, ou só pelo app e pela conta web? Há previsão de API?
> 9. Como funciona a contestação (chargeback) no cartão online: prazo, custo e se há
>    proteção contra fraude?
>
> **Integração**
> 10. Os avisos do webhook (`paid`, `settled`, `refunded`) e a consulta `payment_check`
>     informam a taxa ou o valor líquido de cada venda? Se não, onde consigo o líquido por
>     venda (relatório, extrato)?
> 11. Existe ambiente de teste (sandbox), ou o teste deve ser feito com vendas reais de
>     R$ 1,00?
> 12. Um link com `valid_until` vencido ainda aceita pagamento? E um link com
>     `single_payment` aceita um segundo pagamento?
> 13. Existe assinatura nos avisos do webhook, ou lista de endereços de origem (IPs) para
>     eu conferir?
> 14. Posso ter uma chave de API separada só para testes, na mesma conta?
>
> **Conta**
> 15. Minha conta atual pode usar o Checkout Integrado (vi o erro
>     `external_checkout_not_enabled` na documentação)? Precisa de alguma liberação ou
>     análise?
> 16. Há limite de valor por venda ou por mês nas vendas online?
>
> Obrigado!

## O que cada resposta decide

| Pergunta | Decisão afetada | ⚠ Muda o plano se… |
| --- | --- | --- |
| 1, 2, 3 | D23 (provedor e plano de recebimento) | O cartão em 1 dia útil custar mais que 4,98% (o Mercado Pago na hora), ou não valer para conta nova |
| 4 | D23 | Mudar o plano online mudar também a taxa da maquininha da loja física |
| 5 | D29 (sem desconto no Pix) | O Pix passar a ter taxa |
| 6 | D28 (até 3x sem juros) | O parcelamento não puder ser limitado |
| 7, 8, 9 | D26 (estorno manual) | A tarifa de estorno for alta, ou houver estorno por API (o plano passa a usá-lo) |
| 10 | D27 (tarifa real ou estimada) | — (só define se a DRE usa a real desde o início) |
| 11, 14 | D30 (homologação com R$ 1,00) | — |
| 12 | D31 (link vence com a reserva) | O link vencido aceitar pagamento: entra uma conferência extra no PR-C |
| 13 | D25 (token no endereço do aviso) | — (assinatura ou lista de IPs viram uma camada a mais) |
| 15, 16 | D23 | A conta não puder usar o Checkout Integrado |

## Se a InfinitePay não servir

O segundo provedor é o **Mercado Pago** (Checkout Pro ou Checkout API). Ele tem aviso
assinado, sandbox e estorno por API, com custo cerca de 50% maior no cenário da seção 5.
As perguntas 1 a 9 valem para ele também, trocando "Checkout Integrado" por "Checkout Pro".
Também vale perguntar se a conta nova já começa com o recebimento na hora ou em 14 dias.
