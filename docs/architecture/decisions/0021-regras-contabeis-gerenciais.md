# ADR-0021 — Regras contábeis gerenciais: receita, adiantamento e perda do fracionamento

## Status
Aceito (08/12/2026), aprovado pelo proprietário. Nada foi implementado.

Não edita ADRs anteriores. Fecha os pontos que o ADR-0005 e o ADR-0006 deixaram
"dependendo de validação com o contador". A obrigação fiscal (ADR-0010) **não** é decidida
aqui.

## Contexto
O plano da integração com o e-commerce (`docs/architecture/ecommerce-integration.md`,
seção 8) deixou três decisões à espera de um contador:
- o momento em que a venda online vira receita (`shipped` ou `delivered`);
- como o adiantamento do cliente aparece na visão gerencial;
- como tratar o custo da perda no fracionamento de decants.

A MAFA não tem contador. O proprietário decidiu tratar essas três como regras **gerenciais**
do ERP. A DRE do ERP é gerencial (RN 11.7), não substitui a contabilidade oficial, e o ERP
não tem balanço.

No código atual:
- `SalesService.confirm` gera receita, baixa de estoque, CMV e entrada de caixa de uma vez.
- O fracionamento (`FractioningService`) calcula o custo da perda (`fractionings.loss_cost`)
  pelo custo por ml do frasco, mas esse valor não entra na DRE nem no custo dos decants.

## Problema
Sem essas regras, o núcleo financeiro da Fase 3 (frente N3: adiantamento, novas origens de
caixa, confirmação quitada por adiantamento) não pode começar, e a perda do fracionamento
fica fora do resultado.

## Decisão
1. **Gatilho da receita:** a venda online é confirmada (receita, baixa de estoque e CMV)
   quando o pedido passa para `shipped`, a saída para entrega. Mantém o padrão da regra K1.
   A receita é reconhecida quando a mercadoria sai do controle da loja, e, na entrega local
   feita pela própria MAFA, saída e entrega costumam acontecer no mesmo dia. `delivered`
   fica rejeitado.
2. **Adiantamento do cliente:**
   - o pagamento aprovado entra no **caixa** (o dinheiro é da loja e está disponível);
   - o mesmo valor fica como **obrigação de entrega** ("pedidos pagos a entregar"), com
     saldo por pedido;
   - o adiantamento **não** é receita, não entra na DRE e não aparece em "quem me deve";
   - na confirmação, o saldo é consumido e a venda nasce quitada, sem nova entrada de caixa;
   - no cancelamento, o saldo sai como reembolso (ADR-0014), sem passar pela receita;
   - a visão gerencial mostra o total de obrigações em aberto ao lado do saldo de caixa, e o
     relatório de obrigações por pedido e por idade (plano, seção 4, item 8).
3. **Tarifa do provedor:** é despesa do período em que o pagamento foi aprovado, mesmo que a
   venda seja confirmada depois. Se o pedido for cancelado, ela não volta, salvo devolução
   do provedor. Mantém o item 5 da seção 4 do plano.
4. **Perda do fracionamento:** é **custo da operação**, no mês do fracionamento, e não entra
   no custo unitário dos decants (mantém o item 3 do ADR-0006 e o que já está implementado).
   - A DRE ganha a linha "Perdas no fracionamento", logo abaixo do CMV, somando `loss_cost`
     das operações do período.
   - A reversão de um fracionamento não devolve a perda já registrada: a perda aconteceu.
   - Assim o custo do decant continua comparável entre frascos, e a perda fica visível para
     ajustar o volume padrão perdido.

## Alternativas consideradas
- **Receita no pagamento.** Infla a receita com pedidos que ainda podem ser cancelados e
  exige estorno de venda. Rejeitada (já rejeitada no ADR-0005).
- **Receita na entrega (`delivered`).** Mais conservadora, mas, na entrega local, quase
  sempre cai no mesmo dia de `shipped` e depende de um segundo registro da equipe.
  Rejeitada.
- **Adiantamento fora do caixa até a confirmação.** Esconderia dinheiro que já está na
  conta. Rejeitada.
- **Perda rateada no custo dos decants do mesmo frasco.** Correta como prática de custo de
  produção, mas faz o custo do decant variar com a perda de cada frasco e esconde a perda
  dentro do CMV. Rejeitada.

## Consequências positivas
- A frente N3 da Fase 3 deixa de depender de validação externa.
- Caixa, obrigação de entrega, receita e perdas ficam separados e conciliáveis.
- A perda do fracionamento passa a aparecer no resultado.

## Consequências negativas
- Sem um contador, não há conferência independente dessas regras. Se a MAFA contratar um, o
  ADR deve ser revisto com ele por um ADR novo.
- A DRE ganha uma linha nova, que exige ajuste no relatório e no teste da DRE.
- O caixa mostra dinheiro que ainda tem obrigação de entrega: a visão gerencial precisa
  deixar as duas coisas lado a lado.

## Dependências
- ADR-0005 (adiantamento e encomenda), ADR-0006 (fracionamento), ADR-0012 (estados do
  pedido), ADR-0014 (reembolso).
- Plano da integração, seção 4 ("Ajustes necessários no financeiro").

## Pontos pendentes
- **Aprovado:** os quatro itens da decisão.
- **Fora deste ADR:** a obrigação de emitir nota fiscal nas vendas online (ADR-0010). Ela
  depende do enquadramento da MAFA (por exemplo, MEI ou Simples Nacional), que o
  proprietário precisa informar e confirmar antes de vender a clientes reais.

## Critérios de validação
- O exemplo da seção 4 do plano (R$ 200,00, tarifa de R$ 8,40, custo de R$ 120,00) passa de
  ponta a ponta: a receita e o CMV só aparecem na DRE do período do `shipped`, e a tarifa
  no período da aprovação.
- Entre a aprovação e o `shipped`, o caixa tem R$ 191,60 a mais e as obrigações de entrega
  em aberto somam R$ 200,00; a DRE do período mostra só a tarifa de R$ 8,40.
- O cancelamento antes do `shipped` zera a obrigação e gera o reembolso, sem receita.
- Fracionar 100 ml em 10 decants de 5 ml com 5 ml de perda gera, na DRE do mês, a linha
  "Perdas no fracionamento" com o custo de 5 ml do frasco; o custo unitário dos decants não
  muda.
