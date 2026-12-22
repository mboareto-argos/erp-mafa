# ADR-0024 — InfinitePay como provedor de pagamento online

## Status
Aceito (22/12/2026). As decisões D23 a D31 do plano da Fase 4 foram aprovadas pelo
proprietário em 11/12/2026. A D28 (parcelamento) foi alterada por ele em 22/12/2026.

Fecha, sem editar o ADR-0007, o que ele deixou pendente: a escolha do provedor e onde fica a
chamada a ele.

## Contexto
O ADR-0007 separou o pedido do provedor de pagamento, mas não escolheu o provedor. O plano da
Fase 4 (`docs/architecture/ecommerce-integration.md`, seções 5 e 6) comparou seis e recomendou
a InfinitePay, à espera das condições comerciais da conta.

**Condições da conta (22/12/2026).** A MAFA já usa a InfinitePay. O proprietário informou que
o cartão cai em 1 dia útil e que o Pix cai na hora, sem taxa, e enviou a tela "Parcelamento e
taxas" do app da própria conta:

| Parcelas | 1x | 2x | 3x | 4x | 5x | 6x | 7x |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Taxa | 4,20% | 6,09% | 7,01% | 7,91% | 8,80% | 9,67% | 12,59% |

Os valores são os mesmos da coluna "1 dia útil" da tabela pública. Isso substitui a proposta
por escrito que o plano pedia.

**O que a documentação do Checkout diz (relida em 22/12/2026):**
- `assured_installments` define até quantas parcelas a loja paga a taxa. Ele **não limita** o
  parcelamento: o checkout sempre oferece até 12x, e acima do número escolhido a taxa é do
  cliente;
- `amount` é o valor cobrado e `paid_amount` é o valor pago. Com a taxa repassada ao cliente,
  o segundo pode ser maior, e a página pede para não exigir que sejam iguais;
- nem o aviso nem a consulta trazem a tarifa ou o valor líquido;
- a consulta (`payment_check`) exige `slug` e `transaction_nsu`, que só chegam no aviso ou na
  volta do cliente ao site. Não há consulta só pelo número do pedido;
- existe o evento `settled` (liquidado), mas a consulta não informa a liquidação;
- não há assinatura do aviso, sandbox, estorno pela API nem cancelamento de link.

## Decisão
1. **Provedor (D23).** InfinitePay, pelo Checkout Integrado, para Pix e cartão, no plano de
   1 dia útil. O Mercado Pago é o segundo provedor, sem implementação.
2. **Onde fica a chamada (D24).** No ERP, no módulo `payments/gateway`. O site recebe só a
   URL da página de pagamento. A chave da API fica só no servidor do ERP.
3. **Confirmação (D25).** O endereço do aviso leva um token secreto por empresa. O aviso e a
   volta do cliente só servem para obter o `slug` e o `transaction_nsu`. O pedido só é
   confirmado quando o `payment_check` responde que está pago.
4. **Comparação de valor.** O que precisa ser igual ao total do pedido é o `amount`. O
   `paid_amount` pode ser maior, e a diferença é custo do cliente com a InfinitePay: não entra
   no adiantamento, na receita nem no caixa do ERP. `paid_amount` menor que `amount` é
   divergência.
5. **Parcelamento (D28).** Até 6x sem juros, com a taxa paga pela loja
   (`assured_installments: 6`). De 7x a 12x, a opção continua aparecendo, com a taxa paga pelo
   cliente, porque a InfinitePay não permite escondê-la.
6. **Tarifa (D27).** Como a InfinitePay não informa a tarifa, a do cartão vem da tabela da
   conta, de 1x a 6x, e fica marcada como estimada. No Pix ela é zero. De 7x a 12x, a tarifa
   da loja também é zero, porque quem paga é o cliente. A conferência é mensal, pelo extrato.
7. **Liquidação.**
   - Pix: na aprovação, porque o dinheiro cai na hora.
   - Cartão: no evento `settled`, aceito só para pagamento já confirmado pela consulta. É uma
     exceção à regra do item 3, porque a consulta não informa a liquidação. O risco é baixo: o
     único efeito é uma transferência entre contas da própria empresa, uma vez só, no valor já
     calculado pelo ERP.
   - O destino é a conta financeira que representa a conta InfinitePay da MAFA no ERP.
8. **Estorno (D26).** A equipe estorna pelo app ou pela conta web e registra o reembolso no
   ERP (ADR-0014). O evento `refunded` serve para conferir os dois.
9. **Validade do link (D31).** Uso único (`single_payment`) e vencimento junto com a reserva do
   pedido (`valid_until`). Pagamento que chegar depois disso vira divergência, e a equipe
   estorna.
10. **Teste (D30).** Pagamentos reais de baixo valor na conta da MAFA, com uma chave de API
    separada para a homologação.

## Efeito do parcelamento na margem
Exemplo com o perfume de R$ 200,00 do plano: custo de R$ 120,00 e custo logístico estimado de
R$ 15,00.

| Pagamento | Tarifa | Sobra para a loja | Margem sobre o preço |
| --- | --- | --- | --- |
| Pix | R$ 0,00 | R$ 65,00 | 32,5% |
| Cartão 1x | R$ 8,40 | R$ 56,60 | 28,3% |
| Cartão 3x | R$ 14,02 | R$ 50,98 | 25,5% |
| Cartão 6x | R$ 19,34 | R$ 45,66 | 22,8% |

O preço do site precisa comportar a tarifa de 6x (9,67%), que é o pior caso da loja.

## Alternativas consideradas
- **Até 3x sem juros (D28 original).** Custa menos por venda. Substituída por decisão do
  proprietário.
- **Recusar o pedido pago de 7x a 12x.** A loja recebe o valor cheio e não paga taxa, então
  não há motivo para recusar.
- **Liquidar o cartão por data (aprovação + 1 dia útil), sem usar o `settled`.** Dependeria de
  um calendário de feriados bancários e registraria liquidação que não aconteceu. Fica como
  alternativa se o `settled` não chegar na validação.

## Consequências
- O PR-B compara o valor pago com o do pedido e marcaria como divergente um pagamento de 7x
  ou mais. O PR-C precisa separar valor cobrado e valor pago na porta do provedor.
- A tela de configuração (PR-D) cadastra as taxas de 1x a 6x. Se a InfinitePay mudar a tabela,
  o proprietário precisa atualizá-la no ERP.
- O texto do site precisa dizer "até 6x sem juros" e não prometer que 6x é o máximo.
- Se o aviso se perder e o cliente não voltar ao site, o ERP não tem como consultar o
  pagamento. A equipe registra o recebimento à mão (D17), como hoje.

## A confirmar no PR-E, com pagamento real
- se o `settled` chega no cartão e no Pix, e o que ele traz;
- se um link vencido recusa mesmo o pagamento;
- se o valor recebido de 7x em diante é o `amount` cheio;
- se o Checkout Integrado já está liberado na conta (a documentação cita o erro
  `external_checkout_not_enabled`);
- se a taxa volta para a loja num estorno.

## Critérios de validação
- Pagamento em 6x: tarifa de 9,67%, estimada, e o pedido confirmado.
- Pagamento em 7x ou mais com `paid_amount` maior que `amount`: pedido confirmado, sem
  divergência, e o adiantamento igual ao total do pedido.
- `amount` diferente do total, ou `paid_amount` menor que `amount`: divergência.
- Aviso com token errado, ou que a consulta não confirma: nenhum efeito.
- `settled` de pagamento não confirmado: nenhum efeito. Repetido: uma transferência só.
