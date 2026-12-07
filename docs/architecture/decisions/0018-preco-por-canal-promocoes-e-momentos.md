# ADR-0018 — Preço por canal, promoções com período e Momentos do site

## Status
Aceito (07/12/2026), aprovado pelo proprietário na análise da Fase 2 (decisões D1 e D2).

A decisão de preço por canal é implementada na Fase 2. Promoções com período, preço de
referência e Momentos são implementados na Fase 3 (etapa C3 do roadmap), sobre a estrutura
de preço por variação da Fase 2.

## Contexto
- Hoje o preço de venda fica em `product_prices`, com histórico, e vale para qualquer venda.
  O ERP só tem um canal de venda: a loja física.
- O ADR-0011 decide frete grátis no site. O custo da entrega precisa ser absorvido pelo
  preço, e o ADR-0011 já aponta o risco: se o preço for único, o aumento para cobrir a
  logística também chega à venda presencial.
- O ADR-0009 deixou como pré-requisito da Fase 2 a decisão de preço igual ou diferente
  entre loja e site, e separou promoções e Momentos para este ADR.
- O protótipo do site mostra:
  - preço "de" e preço "por" em produtos em oferta;
  - Momentos (Dia das Mães, Dia dos Namorados, Black Friday, Natal), com data do momento,
    janela de exibição, curadoria de produtos, perfis de presenteado, mensagens de cartão e
    último dia para pedir;
  - na Black Friday, o preço habitual dos últimos 30 dias ao lado do preço da campanha.
- `Campaign` no ERP é uma mensagem de WhatsApp com público, sem período, produtos nem preço
  (conflito C9).

## Problema
Sem preço por canal, o site ou cobra o mesmo da loja e não cobre a logística, ou força um
aumento no balcão. Sem regra para promoções, o site pode anunciar um "de/por" sem base
verificável, o que expõe a loja a propaganda enganosa (CDC, art. 37).

## Decisão
1. **Preço por canal com herança.** O preço de venda de cada variação vale para todos os
   canais. Uma variação pode ter um **preço próprio do site**. Sem ele, o site usa o preço
   da loja.
   - O preço do site também tem histórico, como o da loja.
   - O custo é um só, por variação, para todos os canais. Custo nunca depende do canal.
   - A margem de cada canal é calculada a partir do mesmo custo.
2. **Promoção com período** (Fase 3): preço promocional por variação e canal, com início e
   fim obrigatórios.
   - Fora do período, o preço volta sozinho ao preço do canal, sem edição manual.
   - Duas promoções do mesmo item e canal não podem se sobrepor no tempo.
   - Uma promoção nunca altera o histórico de preço do canal.
3. **Preço de referência** (Fase 3): o preço "de" exibido numa promoção é sempre o **menor
   preço praticado no canal nos 30 dias anteriores ao início da promoção**, calculado pelo
   ERP a partir do histórico. Nunca é digitado. Se o item não tiver 30 dias de histórico, o
   site não mostra "de/por".
4. **Momento** (Fase 3): entidade nova, separada de `Campaign`, com:
   - data do momento e janela de exibição;
   - produtos da curadoria, com ordem;
   - perfis de presenteado e mensagens de cartão;
   - promoções vinculadas, opcionais;
   - último dia para pedir, calculado pelo prazo de entrega (ADR-0011), nunca digitado.

   `Campaign` continua sendo a mensagem de WhatsApp. Um Momento pode gerar uma campanha,
   mas uma não substitui a outra.
5. A API de canal devolve só o **preço final** de cada variação e, durante uma promoção
   válida, o preço de referência. Nunca devolve custo, margem nem o motivo do preço.

## Alternativas consideradas
- **Preço único para todos os canais.** Mais simples, mas leva o custo do frete grátis ao
  balcão (ADR-0011). Rejeitada.
- **Dois preços obrigatórios por variação.** Dá controle total, mas dobra o trabalho de
  cadastro e reprecificação. Rejeitada em favor da herança.
- **Promoções dentro de `Campaign`.** Reaproveita a tabela, mas mistura mensagem de
  WhatsApp com regra de preço. Rejeitada.
- **Preço "de" digitado.** Mais flexível, mas sem base verificável. Rejeitada.

## Consequências positivas
- O site pode absorver a logística sem mexer no preço do balcão.
- Quem não precisa de preço diferente não cadastra nada a mais.
- O "de/por" do site sempre tem base no histórico real.

## Consequências negativas
- Toda leitura de preço precisa informar o canal.
- Relatórios de margem passam a separar canais.
- A reprecificação ganha um campo opcional a mais.

## Dependências
- ADR-0009 (catálogo e variações), ADR-0011 (frete grátis e prazo), ADR-0008 (exposição sem
  custo).

## Pontos pendentes
- **Aprovado:** itens 1 a 5.
- **Fase 3:** limite de desconto por promoção e quem pode criar uma promoção.

## Critérios de validação
- Variação sem preço do site: o site recebe o preço da loja.
- Variação com preço do site: o site recebe esse preço, e a venda na loja continua com o
  preço da loja.
- O custo e o CMV são os mesmos nos dois canais.
- (Fase 3) Uma promoção fora do período não muda o preço.
- (Fase 3) O preço de referência é o menor preço dos 30 dias anteriores, e some quando não
  há 30 dias de histórico.
