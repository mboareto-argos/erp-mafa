# ADR-0005 — Disponibilidade comercial e venda por encomenda

## Status
Aceito (01/12/2026) — decisão de negócio aprovada. O momento de reconhecer a receita e o
tratamento contábil do adiantamento dependem de validação com o contador (ver "Pontos
pendentes"). Nada foi implementado.

Revisado em 01/12/2026, na Fase 0, para incorporar a regra K1 (regra única de adiantamento
para todo pedido online), aprovada pelo proprietário.

Corresponde ao ADR-001 da consolidação de decisões da integração com o e-commerce.
Planejamento detalhado: `docs/architecture/ecommerce-integration.md`.

## Contexto
A MAFA vende produtos que já estão em estoque e produtos que só serão comprados depois
do pagamento do cliente, com entrega em 5 a 10 dias úteis após a confirmação do pagamento
(ADR-0011). O e-commerce precisa mostrar, por produto, se ele está disponível ou é vendido
por encomenda.

No código atual (`apps/api`, commit `52972b6`):
- `InventoryService.releaseStock` e `reserveStock` recusam a operação sem saldo
  (`STOCK_INSUFFICIENT`), exceto quando `companies.allow_negative_stock` está ligado.
- `SalePayment` só é criado dentro de `SalesService.confirm`, junto com a baixa de estoque,
  o custo congelado e o CMV. Não existe registro de dinheiro recebido antes da venda.
- `SalesService.reserve` reserva sempre a venda inteira (sem reserva parcial) e a reserva
  não expira.
- Os relatórios contam receita, CMV e taxas pela data de criação da venda
  (`sales.created_at`), e não existe data de confirmação na venda.

## Problema
Uma venda por encomenda recebe o dinheiro antes de a mercadoria existir no estoque. Se o
ERP tratar esse recebimento como venda confirmada, ele baixa estoque que não existe, calcula
CMV com o custo errado e antecipa a receita. Se não tratar, o dinheiro entra no caixa sem
origem e a loja perde o controle do que deve entregar.

## Decisão
1. Cada variação publicada tem uma **disponibilidade comercial** própria: `disponível`
   (vende com reserva de estoque) ou `por encomenda` (vende sem estoque, com prazo).
   Variação sem saldo e não marcada como encomenda fica indisponível.
2. **Regra única para todo pedido online** (revisão da Fase 0, item K1): o pagamento
   aprovado gera um **adiantamento de cliente**, que é dinheiro recebido e, ao mesmo tempo,
   uma **obrigação de entrega** da loja. Não gera receita, não baixa estoque e não calcula
   CMV. Isso vale para produto disponível e para encomenda.
3. **Produto disponível:** o pedido reserva estoque na criação.
   **Produto por encomenda:** o pedido não reserva nada até a mercadoria chegar (itens 4 e 5).
4. A compra da mercadoria usa o fluxo atual de Compras. O recebimento entra no estoque e é
   **reservado para o pedido** que originou a encomenda, para não ser vendido a outra pessoa.
5. A receita, a baixa de estoque e o CMV acontecem **uma única vez**, na confirmação da
   venda, consumindo a reserva e quitando a venda com o adiantamento (sem nova entrada de
   caixa). O gatilho da confirmação é o pedido passar para `shipped` (ADR-0012). Se o
   contador indicar a entrega como momento da receita, muda só o gatilho, para `delivered`.
6. Estoque negativo **não** será usado como solução operacional.

## Alternativas consideradas
- **Vender só o que está em estoque.** Simples, mas impede o modelo de negócio da MAFA.
- **Liberar estoque negativo (`allow_negative_stock`).** Já existe no código, mas baixa
  estoque e calcula CMV antes da compra, com o custo médio da data errada. Rejeitada.
- **Confirmar a venda no pagamento e acertar depois.** Mistura dinheiro recebido com receita
  e exige estornos para cada atraso ou cancelamento. Rejeitada.
- **Registrar o adiantamento como conta a receber negativa.** Reaproveitaria tabela, mas
  distorce os relatórios de "quem me deve". Rejeitada.

## Consequências positivas
- Dinheiro recebido, obrigação de entrega, estoque e receita ficam separados e
  conciliáveis.
- O cálculo de CMV e o custo médio continuam corretos, porque só se baixa o que entrou.
- O cancelamento antes da entrega vira devolução do adiantamento, sem estornar venda.

## Consequências negativas
- Novo conceito financeiro (adiantamento) e novo vínculo entre compra, estoque e pedido.
- Pedido misto (itens disponíveis e por encomenda) exige reserva por item ou divisão do
  pedido, o que o código atual não suporta.
- Os relatórios precisam passar a datar receita pela confirmação, não pela criação.

## Dependências
- ADR-0008 (API de integração), ADR-0012 (pedidos online), ADR-0007 (registro de
  pagamento), ADR-0014 (reembolso do adiantamento).
- Correção de concorrência no estoque (trava de saldo), descrita no plano.

## Pontos pendentes
- **Aprovado:**
  - separação entre adiantamento, estoque e receita;
  - todo pagamento online como adiantamento, com confirmação em `shipped` (Fase 0, K1,
    aprovado em 01/12/2026);
  - proibição de estoque negativo;
  - reserva do recebimento para o pedido.
- **Depende de validação com o contador:**
  - se o gatilho da receita fica em `shipped` (padrão) ou passa para `delivered`;
  - como o adiantamento aparece na visão gerencial (o ERP não tem balanço).
- **Depende de decisão técnica:** pedido misto em uma venda com reserva por item, ou um
  pedido com duas vendas.
- **Depende de decisão comercial:** prazo máximo de encomenda e o que fazer quando o
  fornecedor não entrega.

## Critérios de validação
- Pedido de produto disponível pago: o caixa mostra a entrada, o adiantamento aumenta, e o
  estoque fica reservado, sem receita. Ao passar para `shipped`, a receita e o CMV aparecem.
- Pedido por encomenda pago: o caixa mostra a entrada, o saldo de adiantamentos aumenta, e
  estoque, receita e CMV não mudam.
- Recebimento da compra: o estoque entra e fica reservado para o pedido; outra venda não
  consegue usar essa unidade.
- Confirmação: receita e CMV aparecem uma vez, o adiantamento zera e não há nova entrada de
  caixa.
- Cancelamento antes da compra: o adiantamento é devolvido e nenhum relatório mostra
  receita.
- Nenhum fluxo depende de `allow_negative_stock`.
