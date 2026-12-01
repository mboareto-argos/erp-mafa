# ADR-0011 — Entrega gratuita na área atendida e custo logístico no preço

## Status
Aceito (01/12/2026). Como medir o custo logístico por pedido, para compor o preço e a
margem, depende de validação comercial. Nada foi implementado.

Corresponde ao ADR-007 da consolidação de decisões da integração com o e-commerce.

## Contexto
A MAFA entrega só no ABC Paulista. O protótipo do e-commerce (V18) cobra frete fixo de
R$ 14,90 no checkout, e esta decisão substitui esse comportamento.

No ERP:
- A venda não tem campo de frete nem de endereço.
- Não há cadastro de área atendida (as faixas de CEP existem só no protótipo).
- As despesas já têm as categorias `frete` e `transporte`.
- O preço tem histórico em `product_prices` (`sale_price`, `cost_price`, `margin`), e a
  reprecificação já é auditada (`POST /catalog/products/:id/reprice`).

## Problema
Cobrar frete separado aumenta o abandono no checkout. Não cobrar, sem incorporar o custo,
reduz a margem sem que ninguém veja.

## Decisão
1. Entrega **gratuita** para o consumidor dentro da área atendida. Não há linha de frete no
   checkout nem no pedido.
2. O **custo logístico** entra no preço de venda dos produtos. A margem exibida ao
   reprecificar passa a considerar um custo logístico estimado por pedido.
3. O custo real de cada entrega é lançado como **despesa** (categoria `frete` ou
   `transporte`), para a DRE mostrar o resultado real.
4. A **área atendida** (faixas de CEP por cidade) passa a ser configuração da empresa no
   ERP, consultada pelo e-commerce. CEP fora da área não permite fechar o pedido.
5. **Prazo informado:** 5 a 10 dias úteis após a confirmação do pagamento, também como
   configuração da empresa, sem promessa de disponibilidade imediata.

## Alternativas consideradas
- **Frete fixo cobrado (protótipo V18).** Transparente, mas adiciona atrito. Substituída
  por esta decisão.
- **Frete grátis acima de um valor mínimo.** Possível no futuro como regra de promoção.
  Adiada.
- **Cálculo por transportadora.** Desnecessário para entrega local. Rejeitada para o MVP.

## Consequências positivas
- Checkout mais simples, com o total igual à soma dos produtos.
- O resultado real da entrega aparece na DRE como despesa.
- O pedido não precisa de campo de frete, o que mantém o modelo de venda atual.

## Consequências negativas
- Preços dos produtos sobem para absorver a logística, o que afeta também a venda
  presencial se o preço for o mesmo nos dois canais.
- A margem calculada passa a depender de uma estimativa que precisa ser revista.
- O protótipo do e-commerce precisa remover a linha de frete do carrinho e do checkout.

## Dependências
- ADR-0012 (endereço no pedido e validação de CEP no ERP).
- Publicação e preço por canal (ADR-0009), se o preço do site for diferente do da loja.

## Pontos pendentes
- **Aprovado:** frete grátis na área atendida, custo no preço, prazo de 5 a 10 dias úteis.
- **Depende de decisão comercial:**
  - preço igual ou diferente entre loja física e site;
  - valor do custo logístico estimado por pedido;
  - se a área atendida continua sendo as 7 cidades do ABC.
- **Depende de decisão técnica:** onde guardar o custo logístico estimado (configuração da
  empresa ou por canal).

## Critérios de validação
- O total do pedido online é igual à soma dos itens, sem frete.
- CEP fora da área atendida é recusado pelo ERP com mensagem amigável.
- O prazo exibido vem da configuração da empresa.
- O relatório de margem de um produto considera o custo logístico estimado.
- O custo de uma entrega lançado como despesa aparece na DRE do período.
