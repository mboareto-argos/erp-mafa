# ADR-0022 — Modelagem do pedido online, da reserva por item e da disponibilidade

## Status
Aceito (08/12/2026), aprovado pelo proprietário junto com o plano da Fase 3 ("Aprovo tudo").
Nada foi implementado.

Não edita ADRs anteriores. Fecha a modelagem que o ADR-0012 (item 2) deixou "para a etapa
de pedidos" e a decisão técnica pendente do ADR-0005 sobre pedido misto. Aplica as regras
gerenciais do ADR-0021.

## Contexto
No código atual (`main`, 08/12/2026):
- `SalesChannel` não tem `site`. `Customer` não tem CPF nem endereço.
- `SalesService.create` aceita `unitPrice` e `discount` de quem chama a API; o
  `companies.discount_limit` é salvo e não é aplicado (conflito C4).
- `StockReservation` não tem validade, e `SalesService.reserve` reserva sempre a venda
  inteira.
- A venda só recebe dinheiro em `SalesService.confirm`, que também baixa estoque e gera
  CMV (conflitos C1, C7 e C10).
- As rotas de canal existem para o catálogo (`catalog:read`). Os escopos `orders:read`,
  `orders:write` e `payments:write` já estão no contrato, sem rotas.

## Problema
O pedido do site precisa reservar estoque por pouco tempo, ser pago antes da venda existir
como receita, poder misturar itens disponíveis e por encomenda e passar por estados
próprios, sem mudar nada na venda presencial.

## Decisão
1. **Pedido online ligado a uma venda.** Nova tabela `online_orders`, uma linha por pedido,
   ligada 1:1 a uma `sales` criada com `channel = 'site'`. Os itens são os `sale_items` da
   venda: o pedido não duplica itens, preço, custo nem estoque.
   - `number`: sequencial por empresa, começando em **1001** (D16), gerado com trava na
     mesma transação.
   - `external_reference`: única por empresa e canal.
   - `status`: os estados do ADR-0012 (`awaiting_payment`, `paid`, `payment_failed`,
     `preparing`, `shipped`, `delivered`, `cancelled`), separados de `SaleStatus`.
   - Retrato do cliente e da entrega no momento do pedido: nome, e-mail, WhatsApp, CPF
     opcional e endereço completo (CEP, logradouro, número, complemento, bairro, cidade,
     UF). O cadastro do cliente é achado ou criado pela ordem do ADR-0012, item 8.
   - `expires_at` do pedido não pago e datas de cada mudança de estado, com quem mudou.
2. **Preço sempre do ERP.** No pedido do site, o preço de cada item é o preço final do canal
   no momento (preço do site, ou da loja, ou a promoção válida, ADR-0018). O canal manda o
   preço que mostrou; se divergir, o pedido é recusado com os valores atuais
   (`PRICE_CHANGED`). O canal nunca manda desconto. A venda presencial continua aceitando o
   preço digitado, como hoje (D12).
3. **Reserva por item com validade.** `stock_reservations` ganha `expires_at` (nulo na venda
   presencial, que não expira). O pedido não pago reserva os itens disponíveis por
   **30 minutos** (D13), configurável na empresa.
   - **Expiração preguiçosa** (K5): toda consulta de disponibilidade e toda nova reserva
     tratam a reserva vencida como liberada, antes mesmo de o job limpá-la.
   - Ao ficar pago, a reserva deixa de expirar.
4. **Disponibilidade por estado** (K2): cada variação publicada responde `available`,
   `on_order` ou `unavailable`, mais o limite por pedido, **3 unidades** por padrão (D14),
   configurável. Nunca o saldo.
   - `available`: há saldo livre (descontadas as reservas válidas).
   - `on_order`: sem saldo livre e a variação está marcada como "aceita encomenda".
   - `unavailable`: nenhum dos dois.
   A marcação "aceita encomenda" é nova, por variação, e começa desligada.
5. **Pedido misto** (pendência técnica do ADR-0005): um pedido só, com uma venda só. Os itens
   disponíveis são reservados na criação; os por encomenda ficam sem reserva até o
   recebimento da compra (ADR-0005, item 4).
6. **Pagamento como adiantamento** (ADR-0021): o pedido passa a `paid` quando um pagamento é
   registrado. Até o gateway (Fase 4), a equipe registra no ERP o pagamento recebido, por
   exemplo um Pix (D17). Nas duas formas, nasce o adiantamento do cliente e a entrada de
   caixa de origem `customer_advance`, sem receita.
7. **Estados movidos pela equipe:** `preparing`, `shipped` e `delivered`, na tela Pedidos do
   ERP. `shipped` confirma a venda, consumindo o adiantamento sem nova entrada de caixa e a
   reserva. Na encomenda, `shipped` só é permitido com todos os itens recebidos e
   reservados.
8. **Encomenda atrasada** (D19): prazo máximo de **15 dias úteis** a partir do pagamento. O
   ERP destaca o pedido vencido no relatório de obrigações; a equipe decide cancelar, com
   reembolso integral do adiantamento (ADR-0014).
9. **Cancelamento:** pelo canal, só pedido não pago. Pela equipe, em qualquer estado antes de
   `delivered`; com adiantamento, o cancelamento registra o reembolso (saída de caixa de
   origem `customer_refund`). A venda já confirmada segue o cancelamento e a devolução
   atuais.
10. **Rotas de canal novas:** `POST storefront/orders` (`orders:write`, idempotência
    obrigatória), `GET storefront/orders/:number` (`orders:read`, só pedidos da própria
    credencial), `POST storefront/orders/:number/cancel` (`orders:write`) e
    `GET storefront/delivery/check?cep=` (`catalog:read`).

## Alternativas consideradas
- **Pedido como estados novos em `SaleStatus`.** Misturaria o ciclo do site com a venda
  presencial e mudaria telas e relatórios. Rejeitada (já no ADR-0012).
- **Itens próprios do pedido, copiados para a venda no `shipped`.** Duplicaria preço e
  estoque e criaria duas fontes de verdade. Rejeitada.
- **Pedido misto dividido em dois pedidos.** Mais simples no estoque, mas o cliente paga uma
  vez e receberia dois números. Rejeitada.
- **Reserva sem validade, liberada só pelo job.** Prende estoque se o job atrasar.
  Rejeitada (K5).

## Consequências positivas
- A venda presencial não muda: preço livre, reserva sem validade e confirmação como hoje.
- Estoque, custo, CMV e caixa continuam com uma regra só, a da venda.
- O pedido do site nunca define preço nem vê saldo.

## Consequências negativas
- `sales` passa a ter vendas `site` em rascunho ou reservadas por dias (encomenda), o que as
  telas de venda precisam distinguir.
- A reserva com validade exige que todas as consultas de saldo livre ignorem as vencidas.
- O registro manual de pagamento depende da equipe até a Fase 4.

## Dependências
- ADR-0005, 0008, 0011, 0012, 0013, 0014, 0018 e 0021.

## Pontos pendentes
- **Aprovado:** os dez itens da decisão, com D12, D13, D14, D16, D17 e D19 do plano da
  Fase 3.
- **Fora deste ADR:** eventos e webhooks (ADR-0013, PR-H da Fase 3); conta do consumidor
  (ADR-0017, Fase 5).

## Critérios de validação
- Duas criações simultâneas do mesmo pedido com a mesma chave de idempotência geram um
  pedido; duas para a última unidade, com chaves diferentes, geram um pedido e uma recusa.
- Preço divergente é recusado com `PRICE_CHANGED` e os preços atuais.
- Reserva vencida não segura estoque em consulta nem em nova reserva, sem o job rodar.
- A resposta de disponibilidade não tem saldo, custo nem margem.
- Uma venda presencial criada, reservada e confirmada se comporta exatamente como antes.
- O número do pedido começa em 1001 e não se repete entre pedidos simultâneos.
