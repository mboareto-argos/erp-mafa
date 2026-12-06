# ADR-0007 — Gateway de pagamento desacoplado do domínio de pedidos

## Status
Proposto (01/12/2026).
- **Aceito:** a arquitetura de desacoplamento descrita abaixo.
- **Pendente:** a escolha do provedor (InfinitePay, NuPay for Business ou Efí Bank), que
  depende de confirmação comercial de taxas e prazo de liquidação.

Nenhum gateway foi integrado.

Revisado em 01/12/2026, na Fase 0, para incorporar K1 (pagamento aprovado gera adiantamento,
não confirma a venda), aprovado pelo proprietário.

Corresponde ao ADR-003 da consolidação de decisões da integração com o e-commerce.
Comparação técnica dos candidatos: `docs/architecture/ecommerce-integration.md`, seção 5.

## Contexto
Hoje o ERP registra pagamentos só de forma manual, na confirmação da venda:
- `SalePayment` guarda valor, taxa e líquido.
- A taxa é calculada pela forma de pagamento (`payment_methods.fee_rate` e `fee_fixed`).
- Se a forma tem conta vinculada, `CashFlowService.recordTransaction` lança o líquido
  como entrada no caixa.

Não existem pagamento pendente, recusado, id de transação externa, data de liquidação nem
notificação. O Pix existente é um "copia e cola" estático montado a partir da chave Pix da
forma de pagamento.

O requisito operacional prioritário é ter o dinheiro disponível em até um dia útil.

## Problema
Um pagamento online passa por estados que o ERP não conhece: criado, pendente, aprovado,
recusado, liquidado, estornado. O dinheiro aprovado pode levar dias para chegar à conta, e
o provedor pode mudar. Se o pedido depender do formato de um provedor específico, trocar
ou somar provedores obriga a refazer o pedido.

## Decisão
1. O domínio de pedidos conhece só um **pagamento do pedido**, com o próprio estado e os
   valores. Ele não conhece nenhum provedor.
2. Cada provedor é um **adaptador** com uma interface comum:
   - criar cobrança (Pix ou cartão);
   - consultar transação;
   - validar e interpretar notificação;
   - solicitar estorno, quando o provedor permitir;
   - listar liquidações para conciliação.

   A interface proposta está no plano, seção 5.
3. **Aprovação e liquidação são registradas separadamente:**
   - A aprovação lança a entrada numa conta financeira do provedor ("a liquidar").
   - A liquidação transfere o líquido para a conta bancária, reaproveitando `Transfer`, que
     já não é receita nem despesa.
4. Cada pagamento registra **valor bruto, tarifa informada pelo provedor e valor líquido**.
   A taxa cadastrada na forma de pagamento passa a ser só uma estimativa.
5. **Idempotência:**
   - O id da transação no provedor é único por empresa e provedor.
   - Notificações repetidas não geram novo efeito.
   - Nenhuma notificação é aceita sem consulta à API do provedor.
6. A chamada ao provedor fica no servidor do e-commerce ou num módulo de integração (ver
   pendências). O domínio de pedidos do ERP recebe apenas o pagamento já validado.
7. Pix e cartão de crédito são obrigatórios no MVP. Outros meios ficam fora.
8. **Pagamento aprovado não confirma a venda** (Fase 0, K1): ele gera adiantamento de
   cliente (ADR-0005). A venda é confirmada quando o pedido passa para `shipped`
   (ADR-0012).

## Alternativas consideradas
- **Integrar o provedor direto no `SalesService`.** Mais rápido, mas acopla a venda a um
  provedor. Rejeitada.
- **Contratar um orquestrador de pagamentos.** Resolve a troca de provedor, mas adiciona
  custo e mais uma dependência para o volume atual. Adiada.
- **Usar só a taxa estimada da forma de pagamento.** Mais simples, mas a conciliação com o
  extrato fica impossível. Rejeitada.

## Consequências positivas
- O provedor pode ser trocado ou somado sem mudar o pedido.
- O caixa mostra o que já está disponível e o que ainda vai liquidar.
- A taxa real do provedor alimenta a DRE.

## Consequências negativas
- Uma conta financeira "a liquidar" por provedor e uma rotina de conciliação.
- Cada provedor tem formato próprio de notificação e de estorno. O adaptador precisa de
  testes próprios.
- Alguns candidatos não assinam a notificação ou não a trazem com status, então a consulta
  à API passa a ser obrigatória.

## Dependências
- ADR-0008 (credencial de canal e escopo `payments:write`).
- ADR-0012 (estados `awaiting_payment`, `paid` e `payment_failed`).
- ADR-0013 (inbox idempotente).
- ADR-0014 (estornos).

## Pontos pendentes
- **Aprovado:** desacoplamento, separação entre aprovação e liquidação, bruto, tarifa e
  líquido, idempotência por id externo.
- **Depende de negociação comercial:**
  - taxas finais;
  - plano de liquidação (na hora, D+1);
  - taxa de antecipação;
  - custo de estorno;
  - limites de valor;
  - aceite da MAFA como lojista (a NuPay usa lista de espera).
- **Depende de verificação técnica com o provedor:**
  - assinatura ou autenticação da notificação;
  - ambiente de teste para cartão;
  - estorno parcial por API;
  - extrato de liquidações por API.
- **Depende de decisão técnica:** se a chamada ao provedor fica no e-commerce ou num módulo
  do ERP.

## Critérios de validação
- Mesma notificação enviada três vezes: um único pagamento e uma única confirmação.
- Notificação com valor diferente do pedido: o pedido não é confirmado e o caso fica
  sinalizado.
- Pagamento aprovado e ainda não liquidado: o saldo "a liquidar" mostra o valor, e a conta
  bancária não.
- Liquidação: a transferência zera o "a liquidar" daquele pagamento, sem gerar receita nem
  despesa.
- Trocar o adaptador em teste não exige mudança no módulo de pedidos.
