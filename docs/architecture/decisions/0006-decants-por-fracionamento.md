# ADR-0006 — Decants por fracionamento de frasco original

## Status
Aceito (01/12/2026) — o modelo de fracionamento está aprovado. A regra de rateio do custo
(frascos, embalagem e perdas) e o limite para reverter dependem de validação (ver "Pontos
pendentes"). Nada foi implementado.

Corresponde ao ADR-002 da consolidação de decisões da integração com o e-commerce.

## Contexto
Um decant é uma porção de 5 ou 10 ml retirada de um frasco original. Hoje o ERP não tem esse
conceito. Cada produto tem uma única variação implícita, criada em `ProductsService.create`,
e não há rota nem tela para criar outras. O estoque é controlado em quantidade decimal
(`Decimal(14,3)`) por variação, sem unidade de volume. O custo vem do último
`product_prices.cost_price` do produto (`currentUnitCost` em `inventory/kits/kits.service.ts`).

O mecanismo mais próximo é a montagem de kit (`KitAssembly`, origem `kit_assembly` em
`stock_movements`): consome peças, gera estoque do kit e calcula o custo como soma das
peças. Ele é append-only e tem desmontagem.

## Problema
Sem fracionamento, ou o frasco aberto continua no estoque como inteiro (e o estoque
mente), ou os decants entram sem custo de origem (e o CMV mente). A loja também precisa
saber quanto volume ainda resta no frasco aberto e quanto se perdeu.

## Decisão
1. Decants são **variações** do mesmo produto (ex.: 100 ml frasco, 5 ml decant, 10 ml
   decant), cada uma com SKU, preço e estoque próprios.
2. O fracionamento é uma **operação registrada**, no mesmo molde de `KitAssembly`.
   - Abre um frasco: saída de 1 unidade do frasco, origem nova `fractioning`.
   - Registra o volume original do frasco.
   - Gera entradas de N decants, com volume fracionado por decant.
   - Registra perda operacional em ml, com motivo.
   - Mantém o volume restante do frasco aberto enquanto ele não for esgotado.
3. **Custo proporcional:** custo do decant = custo do frasco × (ml do decant ÷ ml do frasco),
   mais o custo do frasco vazio e da embalagem, quando cadastrado. A perda entra como custo
   da operação, e não como receita a menos.
4. Toda operação gera movimentações imutáveis. A reversão é uma operação compensatória,
   nunca uma edição. Ela só é permitida para decants ainda em estoque.

## Alternativas consideradas
- **Decant como produto separado, sem vínculo.** Funciona hoje, sem código novo, mas perde
  a relação com o frasco, o custo de origem e o controle de volume. Rejeitada como solução
  final; aceitável só como transição.
- **Estoque do frasco em ml.** Daria volume direto, mas mudaria a unidade de todas as
  vendas e compras do perfume. Rejeitada.
- **Reaproveitar `KitAssembly` como está.** O kit não tem volume, perda nem frasco aberto
  com saldo. Rejeitada como está, mas usada como modelo.

## Consequências positivas
- Estoque, custo e CMV dos decants passam a ser rastreáveis até o frasco de origem.
- Perdas aparecem como custo operacional mensurável.
- O e-commerce recebe variações reais com preço e disponibilidade próprios.

## Consequências negativas
- Exige gestão de variações, que hoje não existe (tela, rota e regra de unicidade).
- `currentUnitCost` resolve o custo por produto, não por variação. Frasco e decant do mesmo
  produto têm custos diferentes, então o custo precisa passar a ser resolvido por variação.
- Novo valor no enum `StockMovementOriginType` e nova tabela de fracionamento.

## Dependências
- ADR-0009 (variações no catálogo publicado).
- Ajuste de custo por variação no núcleo de estoque.

## Pontos pendentes
- **Aprovado:** decant como variação; fracionamento rastreável e reversível; custo
  proporcional ao volume.
- **Depende de validação com o contador:** como ratear o custo da perda (custo da
  operação ou dos decants daquele frasco).
- **Depende de decisão de negócio:**
  - volume padrão perdido por frasco;
  - se o frasco aberto pode voltar a ser vendido como inteiro (hoje proposto como não);
  - se o custo do frasco vazio e da embalagem entra no decant.

## Critérios de validação
- Fracionar um frasco de 100 ml em 10 decants de 5 ml com 5 ml de perda: o estoque do frasco
  cai 1, o dos decants sobe 10, o volume restante é 45 ml e a perda fica registrada.
- O custo dos 10 decants somado ao custo atribuído à perda e ao restante é igual ao custo
  do frasco.
- A reversão de decants não vendidos devolve o volume ao frasco aberto, e a reversão de um
  decant já vendido é recusada.
- O histórico de movimentações mostra cada passo com origem `fractioning`.
