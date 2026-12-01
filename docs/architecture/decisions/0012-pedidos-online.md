# ADR-0012 — Pedidos online com ciclo de vida próprio

## Status
Aceito (01/12/2026): o ciclo de vida e a separação da venda presencial estão aprovados.
- **Pendente de decisão técnica:** a forma de modelar (entidade de pedido sobre a venda
  atual).
- **Implementação futura, ainda sem desenho final:** número comercial, referência externa,
  expiração de reserva, validação de preço e disponibilidade, e endereço.

Nada foi implementado.

Corresponde ao ADR-008 da consolidação de decisões da integração com o e-commerce.

## Contexto
A venda atual (`sales`) tem `SaleStatus`: `draft`, `reserved`, `confirmed`, `cancelled`,
`partially_returned`, `returned`. Ela é usada pela venda presencial e pelas telas, relatórios
e testes existentes.

Pontos do código que afetam o pedido online:
- **Canal:** `SalesChannel` não tem `site`.
- **Número e referência:** não há número legível (o recibo mostra os 8 primeiros caracteres
  do UUID) nem referência externa.
- **Entrega:** não há endereço nem etapas de entrega.
- **Preço:** `SalesService.create` aceita `unitPrice` e `discount` do cliente da API, sem
  comparar com o preço vigente. `companies.discount_limit` é salvo, mas não é aplicado.
- **Reserva:** é sempre da venda inteira e não expira.
- **Estoque:** o saldo é lido e depois decrementado, sem trava. Duas confirmações
  simultâneas podem passar pela checagem.

## Problema
O pedido online tem etapas que a venda presencial não tem (aguardar pagamento, preparar,
enviar, entregar) e precisa de garantias que a venda digitada pela equipe dispensa: preço
validado no servidor, número para o cliente, referência para não duplicar e reserva com
prazo.

## Decisão
1. O pedido online tem **ciclo de vida próprio**, separado de `SaleStatus`, com os estados
   `awaiting_payment`, `paid`, `preparing`, `shipped`, `delivered`, `cancelled` e
   `payment_failed`.
2. O pedido usa a venda atual para estoque, custo, CMV e caixa. Ele não recria essas regras.
   A forma proposta é uma entidade de pedido online ligada à venda, mais o valor `site` em
   `SalesChannel`. A modelagem final é decidida na etapa de pedidos.
3. Pedidos por encomenda registram a aquisição e o recebimento da mercadoria, com vínculo
   entre o pedido, a compra e a reserva do recebimento (ADR-0005).
4. **A implementar futuramente:**
   - número comercial legível e sequencial por empresa;
   - referência externa única por empresa e canal;
   - expiração da reserva, com liberação por job agendado;
   - preço, desconto e disponibilidade validados no ERP (o canal nunca define preço);
   - endereço e dados de entrega, com CPF opcional.
5. A venda presencial continua funcionando exatamente como hoje.

## Alternativas consideradas
- **Acrescentar os estados online em `SaleStatus`.** Mistura dois ciclos e obriga a rever
  telas, relatórios (`COUNTED_SALE_STATUSES`) e testes da venda presencial. Rejeitada.
- **Sistema de pedidos separado no e-commerce.** Cria segundo controle de estoque e caixa.
  Rejeitada (ADR-0008).

## Consequências positivas
- A venda presencial não muda.
- O pedido herda as regras já testadas de estoque, custo e caixa.
- O cliente recebe número legível e acompanhamento por etapa.

## Consequências negativas
- Duas máquinas de estado relacionadas (pedido e venda) precisam de regras de
  correspondência claras e testadas.
- Pedido misto (disponível e por encomenda) exige reserva por item ou mais de uma venda
  por pedido.
- Validar preço no servidor muda o comportamento de `POST /sales` se for aplicado também
  à equipe. Proposto só para o canal, com o limite de desconto aplicado à equipe numa
  decisão separada.

## Dependências
- ADR-0008 (credencial e escopos).
- ADR-0005 (encomenda e adiantamento).
- ADR-0011 (área atendida e prazo).
- ADR-0007 (pagamento).
- ADR-0013 (eventos de status).
- Correção de concorrência no estoque.

## Pontos pendentes
- **Aprovado:** ciclo de vida, separação da venda presencial, vínculo com compra e
  recebimento para encomenda.
- **Adiado para a etapa de pedidos:**
  - modelagem exata;
  - formato do número;
  - tempo de expiração da reserva;
  - reserva por item ou divisão do pedido.
- **Depende de decisão de negócio:** quem move `preparing`, `shipped` e `delivered`
  (telas do ERP) e se haverá código de rastreio.

## Critérios de validação
- O mesmo pedido enviado duas vezes com a mesma chave cria um único pedido.
- Pedido com preço diferente do vigente é recusado com os preços atuais.
- Duas compras simultâneas da última unidade: só uma consegue reservar.
- Reserva expirada é liberada, e o pedido vai para `cancelled`.
- Todos os testes atuais de vendas continuam passando sem alteração.
