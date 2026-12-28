# Integração ERP × e-commerce MAFA Store — planejamento

> **Somente planejamento.** Este documento e os ADR-0005 a ADR-0017 registram decisões e
> análise. Nenhuma entidade, migration, endpoint, configuração ou regra de negócio foi
> alterada. Nenhuma implementação começa sem aprovação explícita do proprietário.

- **Base verificada:** branch `main`, commit `52972b6` (01/12/2026).
- **Auditoria completa anterior:** documento "MAFA Store — Auditoria do ERP e plano de
  integração com o e-commerce" (Claude Docs, fora do repositório).
- **Fonte de verdade:** este arquivo e os ADRs. A auditoria fica **superada** onde
  divergir, em especial:
  - frete fixo de R$ 14,90 e `shippingFee` nos contratos (substituídos por frete grátis,
    ADR-0011);
  - confirmação da venda no pagamento (substituída pela regra K1);
  - `maxQuantity` na disponibilidade (substituído pela regra K2).
- **Revisão da Fase 0 (01/12/2026):** contradições K1 a K5 resolvidas e ADR-0015 a 0017
  criados, aprovados pelo proprietário. Ver as seções 2 e 6.

## Ciclo de desenvolvimento por fase

Cada fase segue um ciclo fixo, definido pelo proprietário:

1. **Análise:** inspeção do código e plano de alteração.
2. **Aprovação:** do proprietário.
3. **Implementação:** só no escopo aprovado.
4. **Validação:** testes, migrations e regressões.
5. **Revisão:** do proprietário.
6. **Documentação:** ADRs, este roadmap e `docs/project-update-log.md`.

**Nenhuma fase começa enquanto os critérios de aceite da fase anterior não estiverem
atendidos.**

## 1. Mapa das decisões

| Consolidação | ADR no repositório | Título | Status |
| --- | --- | --- | --- |
| ADR-001 | [ADR-0005](decisions/0005-disponibilidade-e-encomendas.md) | Disponibilidade comercial e venda por encomenda | Aceito; receita e adiantamento definidos no ADR-0021 |
| ADR-002 | [ADR-0006](decisions/0006-decants-por-fracionamento.md) | Decants por fracionamento | Aceito; perda como custo da operação (ADR-0021) |
| ADR-003 | [ADR-0007](decisions/0007-gateway-de-pagamento.md) | Gateway desacoplado | Arquitetura aceita; provedor definido no ADR-0024 |
| ADR-004 | [ADR-0008](decisions/0008-api-de-integracao-por-canal.md) | API de integração por canal | Aceito |
| ADR-005 | [ADR-0009](decisions/0009-catalogo-e-inteligencia-olfativa.md) | Catálogo e inteligência olfativa | Aceito; listas e escalas dependem da curadoria |
| ADR-006 | [ADR-0010](decisions/0010-nota-fiscal-fora-do-mvp.md) | Nota fiscal fora do MVP | Adiado; o proprietário decidiu vender só com recibo (08/12/2026) |
| ADR-007 | [ADR-0011](decisions/0011-entrega-gratuita-e-preco.md) | Entrega gratuita e custo no preço | Aceito; custo logístico estimado em R$ 15,00 por pedido (08/12/2026) |
| ADR-008 | [ADR-0012](decisions/0012-pedidos-online.md) | Pedidos online | Aceito; modelagem adiada para a etapa de pedidos |
| ADR-009 | [ADR-0013](decisions/0013-eventos-e-sincronizacao.md) | Eventos e sincronização | Aceito; Vercel Cron (conta Pro) |
| ADR-010 | [ADR-0014](decisions/0014-cancelamentos-e-reembolsos.md) | Cancelamentos e reembolsos | Aceito; prazos legais dependem de validação |
| Fase 0 | [ADR-0015](decisions/0015-localizacao-do-ecommerce.md) | E-commerce em `apps/storefront`, com deploy, banco e domínio próprios | Aceito |
| Fase 0 | [ADR-0016](decisions/0016-ambientes-migrations-e-observabilidade.md) | Ambientes, migrations e observabilidade | Aceito; plano Pro e domínio da API confirmados |
| Fase 0 | [ADR-0017](decisions/0017-conta-do-consumidor-e-lgpd.md) | Conta do consumidor e LGPD | Aceito; textos e retenção dependem do jurídico |
| Fase 2 | [ADR-0018](decisions/0018-preco-por-canal-promocoes-e-momentos.md) | Preço por canal, promoções com período e Momentos | Aceito; preço por canal na Fase 2, promoções na Fase 3, Momentos na Fase 5 (D11) |
| Fase 2 | [ADR-0019](decisions/0019-conteudo-editorial-e-variacoes-do-catalogo.md) | Conteúdo editorial, tipos de variação e carga inicial | Aceito; publicação de referências depende do jurídico |
| Operação | [ADR-0020](decisions/0020-pipeline-de-release.md) | Pipeline de release: homologação automática e produção com aprovação | Aceito |
| Fase 3 | [ADR-0021](decisions/0021-regras-contabeis-gerenciais.md) | Regras contábeis gerenciais: receita, adiantamento e perda do fracionamento | Aceito; nota fiscal fora |
| Fase 3 | [ADR-0022](decisions/0022-modelagem-do-pedido-online.md) | Modelagem do pedido online, reserva por item e disponibilidade | Aceito |
| Fase 3 | [ADR-0023](decisions/0023-despachante-de-eventos-e-assinatura-de-webhook.md) | Despachante de eventos, assinatura do webhook e limites do job | Aceito |
| Fase 4 | [ADR-0024](decisions/0024-infinitepay-como-provedor-de-pagamento.md) | InfinitePay como provedor de pagamento online | Aceito; pontos a confirmar com pagamento real no PR-E |
| Fase 5 | [ADR-0025](decisions/0025-conta-acompanhamento-e-dados-do-site.md) | Conta, acompanhamento do pedido, e-mail e dados do site | Aceito; textos e retenção dependem do jurídico |

A numeração segue a convenção do repositório (`NNNN-titulo.md`, a partir do último ADR
existente, ADR-0004). Os ADR-0001 a 0004 não foram editados. Os ADR-0005, 0007, 0008, 0009,
0012 e 0013 foram revisados na Fase 0, com aprovação explícita do proprietário, como exige
o `AGENTS.md`.

## 2. Conflitos entre as decisões e o código atual

Cada ponto foi conferido no código desta base.

| # | Decisão | Comportamento atual | Onde | Gravidade |
| --- | --- | --- | --- | --- |
| C1 | Dinheiro recebido separado da receita (0005) | O pagamento só existe na confirmação da venda, junto com baixa de estoque, custo e CMV | `SalesService.confirm`, `SalePayment` | Alta |
| C2 | Receita reconhecida na confirmação (0005) | Relatórios e DRE datam receita, CMV e taxas por `sales.created_at` e `sale_payments.created_at`; a venda não tem data de confirmação | `reporting.service.ts` (`getSalesSummary`, `COUNTED_SALE_STATUSES`) | Alta |
| C3 | Sem estoque negativo, reserva por pedido (0005, 0012) | Checagem de saldo sem trava e sem `CHECK` no banco; reserva sempre da venda inteira, sem expiração | `InventoryService.releaseStock`, `reserveStock`, `SalesService.reserve` | Alta |
| C4 | Preço validado no ERP (0012) | `unitPrice` e `discount` vêm do cliente da API; `discount_limit` salvo e não aplicado | `SalesService.create`, `CompanyService` | Alta |
| C5 | Nunca expor custo (0008) | `GET /catalog/products/:id` devolve `prices` com `cost_price` | `ProductsService` (`prices` sem `select`) | Média |
| C6 | Variações e decants (0006, 0009) | Uma variação implícita por produto, sem rota de criação; custo resolvido por produto (`currentUnitCost`) | `ProductsService.create`, `kits.service.ts` | Média |
| C7 | Cancelamento após confirmação devolve o dinheiro (0014) | O cancelamento só estorna transações de caixa com origem `sale_payment`. Uma venda quitada com adiantamento (sem entrada de caixa) não teria o que estornar | `SalesService.cancel` | Média |
| C8 | Idempotência obrigatória (0008) | `Idempotency-Key` é opcional; sem ela, não há proteção | `IdempotencyService.execute` | Média |
| C9 | Promoções e Momentos do site (0009) | `Campaign` é mensagem de WhatsApp com público, sem período, produtos nem preço | `campaigns` | Média |
| C10 | Aprovação separada da liquidação (0007) | A entrada de caixa do pagamento é imediata, pelo líquido, na conta da forma de pagamento | `SalesService.confirm`, `CashFlowService` | Média |
| C11 | Frete grátis (0011) | Sem conflito no ERP. O protótipo do e-commerce (V18) cobra R$ 14,90 e precisa mudar | protótipo | Baixa |
| C12 | Eventos com job agendado (0013) | Não há job, fila nem forma confirmada de agendar execução no deploy atual | `apps/api`, runbook | Média |

Itens da auditoria anterior reconferidos e **resolvidos**:
- **Sinal do estorno:** o estorno de caixa grava `type: 'out'` com valor negativo, e o saldo
  é a soma de `amount` (`CashFlowService.getAccountBalance`). O sinal está correto.
- **Atomicidade da idempotência:** é atômica. O `TenantTransactionInterceptor` envolve a
  requisição inteira numa transação, e o `IdempotencyService` usa o mesmo cliente
  transacional. A chave e a ação fazem commit ou rollback juntas, e uma requisição igual
  concorrente espera o índice único e recebe a resposta gravada. Condição: as rotas de
  canal precisam preencher `request.user.companyId` (ADR-0008, item 9).

### Contradições entre documentos resolvidas na Fase 0

| # | Contradição | Resolução aprovada | ADRs revisados |
| --- | --- | --- | --- |
| K1 | Momento da receita do produto disponível (no pagamento ou na confirmação) | Todo pagamento online vira adiantamento. A venda é confirmada quando o pedido passa para `shipped` | 0005, 0007, 0012 |
| K2 | A disponibilidade devolvia `maxQuantity`, revelando o estoque exato | Só o estado, mais um limite fixo por pedido configurável | 0008 |
| K3 | A auditoria previa frete de R$ 14,90 | A auditoria fica superada; vale o ADR-0011 (frete grátis) | este arquivo |
| K4 | Limite de requisições em memória é ineficaz em funções com várias instâncias | Contador no Postgres ou firewall do Vercel | 0008 |
| K5 | A expiração da reserva dependia da frequência do job | Expiração preguiçosa; o job só limpa e envia eventos | 0012, 0013 |

## 3. Compatibilidade por ADR

As migrations listadas são **potenciais**: nenhuma foi criada.

### ADR-0005 — Disponibilidade e encomendas
- **Módulos afetados:** sales, inventory, purchasing, cash-flow, financial-accounts,
  reporting.
- **Tabelas:**
  - existentes: `sales`, `sale_payments`, `stock_balances`, `stock_reservations`,
    `stock_movements`, `purchases`, `purchase_items`, `purchase_receipts`,
    `financial_transactions`, `payment_methods`;
  - novas: adiantamento de cliente e seus movimentos.
- **Endpoints reaproveitáveis:** `POST /purchasing/purchases`, `/:id/order`,
  `/:id/receive` (compra e recebimento da encomenda); `POST /sales/:id/confirm`
  (confirmação final).
- **Endpoints novos prováveis:**
  - consulta de adiantamentos em aberto (obrigações de entrega);
  - vínculo entre item de compra e pedido;
  - reserva de recebimento para pedido.
- **Risco de quebra:**
  - mudar a data de receita dos relatórios para a confirmação altera números históricos
    exibidos (vendas antigas não têm data de confirmação);
  - confirmar com adiantamento não pode gerar nova entrada de caixa.
- **Migrations potenciais:**
  - `sales.confirmed_at` (com preenchimento das vendas antigas);
  - tabelas de adiantamento;
  - novos valores em `FinancialTransactionOriginType`;
  - vínculo pedido × compra.
- **Testes:**
  - fluxo completo de encomenda (ver seção 4);
  - relatório não conta receita antes da confirmação;
  - estoque recebido para encomenda não fica disponível para outra venda;
  - isolamento entre empresas.

### ADR-0006 — Decants
- **Módulos afetados:** catalog (variações), inventory (fracionamento, custo por variação).
- **Tabelas:**
  - existentes: `product_variants`, `product_prices`, `stock_movements`,
    `stock_balances`;
  - novas: fracionamento (frasco aberto, volume original, fracionado, restante, perda).
- **Endpoints reaproveitáveis:** `GET /inventory/movements`, `GET /inventory/balances`.
  `POST /kits/:productId/assemble` serve como modelo, não como rota.
- **Endpoints novos prováveis:**
  - criar e editar variação;
  - fracionar, reverter fracionamento e consultar frasco aberto.
- **Risco de quebra:**
  - custo por variação muda `currentUnitCost`, usado por vendas e kits;
  - o web assume uma variação por produto (`product.variants[0]`) na página de produto, na
    nova venda, na nova compra e no editor de kit; essas telas precisam tratar várias
    variações.
- **Migrations potenciais:**
  - atributos estruturados da variação;
  - tabela de fracionamento;
  - origem `fractioning` em `StockMovementOriginType`;
  - custo por variação.
- **Testes:**
  - cálculo de custo proporcional com o exemplo do ADR;
  - reversão recusada para decant vendido;
  - CMV do decant vendido igual ao custo proporcional.

### ADR-0007 — Gateway
- **Módulos afetados:** payments, sales, cash-flow, financial-accounts; novo módulo de
  integração de pagamentos.
- **Tabelas:**
  - existentes: `payment_methods`, `sale_payments`, `financial_accounts`,
    `financial_transactions`, `transfers`, `idempotency_records`;
  - novas: pagamento externo (provedor, id da transação, estado, bruto, tarifa, líquido,
    datas de aprovação e liquidação).
- **Endpoints reaproveitáveis:** `POST /cash-flow/transfers` (liquidação),
  `GET /financial-accounts/:id/balance`.
- **Endpoints novos prováveis:**
  - registro de pagamento pelo canal;
  - consulta de pagamentos do pedido;
  - conciliação de liquidações.
- **Risco de quebra:** a taxa de `payment_methods` hoje é usada no cálculo do líquido da
  venda presencial e não pode mudar para ela.
- **Migrations potenciais:** tabela de pagamento externo, unicidade por empresa, provedor e
  id externo.
- **Testes:**
  - notificação repetida;
  - valor divergente;
  - aprovado sem liquidar;
  - liquidação por transferência;
  - adaptador falso para teste de contrato.

### ADR-0008 — API de integração por canal
- **Módulos afetados:** identity e tenancy (novo guard), prisma (contexto de tenant),
  idempotency, `main.ts` (limite de requisições e cabeçalhos).
- **Tabelas:**
  - existentes: `idempotency_records`, `audit_logs`;
  - nova: credencial de integração.
- **Endpoints reaproveitáveis:** nenhum diretamente para o canal. Os serviços (catálogo,
  vendas, estoque) são reaproveitados por trás de controllers novos.
- **Endpoints novos prováveis:** `/api/v1/storefront/*` (catálogo, detalhe, disponibilidade,
  cotação, pedido, consulta, pagamento, cancelamento) e gestão de credenciais na área
  administrativa.
- **Risco de quebra:**
  - o `TenantTransactionInterceptor` hoje lê `request.user.companyId`, e a credencial de
    canal precisa preencher o mesmo contexto sem afetar o JWT;
  - um limite de requisições global mal configurado pode afetar o web do ERP.
- **Migrations potenciais:** tabela de credenciais com RLS, ou exceção documentada como
  `invitations`.
- **Testes:**
  - isolamento entre empresas;
  - token errado por tipo de rota;
  - escopo ausente;
  - credencial revogada;
  - teste de não vazamento de campos internos.

### ADR-0009 — Catálogo e inteligência olfativa
- **Módulos afetados:** catalog, imports (carga inicial), web do ERP (telas de curadoria).
- **Tabelas:**
  - existentes: `products`, `product_variants`, `product_prices`, `categories`, `brands`,
    `tags`;
  - novas:
    - imagens, slug e descrição;
    - publicação por canal;
    - perfil olfativo, notas e camadas;
    - acordes, ocasiões e sensações;
    - referências com tipo;
    - linha da fragrância;
    - promoções com período.
- **Endpoints reaproveitáveis:** `GET /catalog/categories`, `GET /catalog/brands` (dados);
  `POST /imports/:entityType/preview` e `confirm` (carga inicial com novo tipo de entidade).
- **Endpoints novos prováveis:** CRUD da ficha olfativa e das listas de domínio; publicação
  por canal; catálogo e detalhe de canal.
- **Risco de quebra:** trocar `image_url` por várias imagens afeta telas e o importador de
  produtos. Manter `image_url` como imagem principal durante a transição.
- **Migrations potenciais:** as tabelas acima, todas aditivas.
- **Testes:**
  - referência sem tipo recusada;
  - ficha não aprovada fora do canal;
  - slug único por empresa;
  - não vazamento de custo.

### ADR-0010 — Nota fiscal
- **Módulos afetados:** nenhum no MVP. Sales e customers só coletam CPF e endereço
  (ADR-0012).
- **Tabelas:** nenhuma fiscal.
- **Endpoints reaproveitáveis:** `GET /public/receipts/:token` (recibo).
- **Endpoints novos:** nenhum.
- **Risco de quebra:** nenhum.
- **Migrations:** nenhuma fiscal.
- **Testes:** o pedido online completa o ciclo sem etapa fiscal.

### ADR-0011 — Entrega gratuita e preço
- **Módulos afetados:** tenancy (configuração da empresa), catalog (margem na
  reprecificação), expenses (custo real), reporting (margem).
- **Tabelas:**
  - existentes: `companies`, `product_prices`, `expenses`;
  - novas: área atendida (faixas de CEP), prazo e custo logístico estimado.
- **Endpoints reaproveitáveis:** `GET/PATCH /company`, `POST /catalog/products/:id/reprice`,
  `POST /expenses`.
- **Endpoints novos prováveis:** consulta de área atendida e prazo pelo canal.
- **Risco de quebra:** se o preço for único entre loja e site, o aumento para absorver a
  logística também atinge a venda presencial.
- **Migrations potenciais:** campos ou tabela de área atendida e custo logístico.
- **Testes:**
  - CEP fora da área recusado;
  - total do pedido sem frete;
  - margem com custo logístico.

### ADR-0012 — Pedidos online
- **Módulos afetados:** sales, inventory, customers, idempotency; novo submódulo de pedidos
  online.
- **Tabelas:**
  - existentes: `sales`, `sale_items`, `stock_reservations`, `customers`,
    `idempotency_records`;
  - novas: pedido online (número, referência externa, estado, endereço, expiração) e
    endereços de cliente.
- **Endpoints reaproveitáveis (serviços):**
  - `SalesService.create`, `reserve`, `confirm`, `cancel`;
  - `POST /sales/:id/receipt-link` para o recibo.
- **Endpoints novos prováveis:**
  - criação e consulta de pedido pelo canal;
  - cancelamento pelo canal;
  - telas para mover `preparing`, `shipped` e `delivered`.
- **Risco de quebra:**
  - aplicar validação de preço em `POST /sales` muda a venda presencial;
  - a trava de estoque muda a mensagem e o tempo de resposta sob concorrência;
  - o valor novo `site` em `SalesChannel` precisa ser tratado nas telas e relatórios que
    listam canais.
- **Migrations potenciais:**
  - valor `site` em `SalesChannel`;
  - tabela de pedido online;
  - `CHECK` de saldo não negativo condicionado à configuração;
  - expiração em `stock_reservations`;
  - endereço e CPF de cliente.
- **Testes:**
  - concorrência na última unidade;
  - idempotência do pedido;
  - preço alterado;
  - expiração da reserva;
  - suíte atual de vendas sem regressão.

### ADR-0013 — Eventos e sincronização
- **Módulos afetados:** novo módulo de eventos; sales, catalog e pedidos passam a gravar
  eventos na transação.
- **Tabelas:** nova outbox de eventos (com estado, tentativas e próximo envio).
- **Endpoints reaproveitáveis:** nenhum.
- **Endpoints novos prováveis:** rota interna do job agendado, protegida; consulta de
  eventos falhos para a equipe.
- **Risco de quebra:** gravar evento dentro de transações existentes aumenta o tempo da
  transação. Manter o evento pequeno.
- **Migrations potenciais:** tabela de outbox, com RLS ou exceção documentada.
- **Testes:**
  - rollback não cria evento;
  - retry até o sucesso;
  - assinatura;
  - evento falho visível.

### ADR-0014 — Cancelamentos e reembolsos
- **Módulos afetados:** sales, novo pagamento externo, cash-flow, adiantamentos, audit.
- **Tabelas:**
  - existentes: `sales`, `sale_returns`, `financial_transactions`, `audit_logs`;
  - nova: reembolso (solicitação, motivo, valor, responsável, datas, resultado,
    comprovante).
- **Endpoints reaproveitáveis:** `POST /sales/:id/cancel`, `POST /sales/:id/return`.
- **Endpoints novos prováveis:** registrar, concluir e consultar reembolso; cancelamento
  pelo canal só para pedido não pago.
- **Risco de quebra:** o cancelamento de venda quitada com adiantamento não estorna caixa
  hoje (C7). A regra precisa reconhecer o adiantamento sem mudar o cancelamento presencial.
- **Migrations potenciais:** tabela de reembolso, unicidade por idempotência.
- **Testes:**
  - parcial e total;
  - soma acima do pago recusada;
  - repetição idempotente;
  - efeito antes e depois da confirmação.

## 4. Revisão financeira: venda por encomenda

### Princípio
Os quatro conceitos ficam separados e nunca se misturam numa mesma operação:
- **Dinheiro recebido** é caixa (`financial_transactions`).
- **Obrigação de entrega** é o saldo de adiantamentos do cliente.
- **Estoque** é `stock_movements` e `stock_balances`.
- **Receita e CMV** nascem só na confirmação da venda.

**Produto disponível (regra K1):** segue o mesmo fluxo, sem os eventos 4 e 5. A reserva é
feita na criação do pedido (evento 1), o pagamento vira adiantamento (evento 2) e a
confirmação acontece em `shipped` (evento 6).

### Exemplo
Um perfume por encomenda vendido por R$ 200,00, tarifa do provedor de R$ 8,40 e custo de
compra de R$ 120,00.

| # | Evento | Caixa | Adiantamento (obrigação) | Estoque | Receita | CMV | Situação no ERP atual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Pedido criado, aguardando pagamento | — | — | — | — | — | Não há pedido online |
| 2 | Pagamento aprovado | +191,60 na conta "provedor a liquidar"; tarifa de 8,40 como taxa de pagamento | +200,00 | — | — | — | Não há onde registrar (C1) |
| 3 | Liquidação (D+0 ou D+1) | Transferência de 191,60 para o banco, sem efeito em resultado | — | — | — | — | `transfers` já serve |
| 4 | Compra da mercadoria | Conta a pagar ou saída, como hoje | — | Em trânsito, se pedida | — | — | Já existe |
| 5 | Recebimento | — | — | +1 com custo médio 120,00, reservado para o pedido | — | — | Recebimento existe; reserva para o pedido não |
| 6 | Confirmação (pedido em `shipped`, regra K1) | Nenhuma entrada nova | −200,00 (consumido) | −1 (consome a reserva) | +200,00 | +120,00 | `confirm` existe, mas sempre registra entrada de caixa (C1, C7) |
| 7a | Cancelamento antes da compra | −200,00 de reembolso | −200,00 | — | — | — | Não há reembolso (ADR-0014) |
| 7b | Cancelamento após o recebimento | −200,00 de reembolso | −200,00 | Reserva liberada; item fica disponível | — | — | Idem |
| 7c | Reembolso após a confirmação | −200,00 de reembolso | — | +1 se o item voltar apto | −200,00 (devolução) | −120,00 | Devolução existe; o estorno de caixa depende de C7 |

**Tarifa no cancelamento:** a tarifa de 8,40 já foi registrada como taxa e não volta,
salvo se o provedor devolver.

### Ajustes necessários no financeiro (não implementados)
1. **Adiantamento de cliente:** entidade com saldo por pedido e movimentos de crédito,
   consumo e reembolso. Ela não entra em receita, DRE nem "quem me deve".
2. **Novas origens de caixa:** entrada de adiantamento e saída de reembolso, distintas de
   `sale_payment`, para os relatórios não confundirem.
3. **Confirmação quitada por adiantamento:** a venda registra o pagamento como
   "adiantamento consumido", sem `FinancialTransaction`. A forma `store_credit` já existe
   em `PaymentMethodType` e pode servir de base, mas o consumo precisa estar ligado ao saldo
   do adiantamento e não pode ultrapassá-lo.
4. **Data de confirmação da venda** (`confirmed_at`), e os relatórios passam a usá-la para
   receita, CMV e taxas. Vendas antigas recebem a data atual de criação, que hoje é
   equivalente porque a venda presencial é confirmada na hora.
5. **Taxa real do provedor:**
   - o pagamento externo registra a tarifa informada;
   - a DRE soma essas tarifas além de `sale_payments.fee_amount`;
   - a tarifa de adiantamento entra no período da aprovação.
6. **Conta "provedor a liquidar"** por provedor, com liquidação por `transfers`.
7. **Cancelamento com adiantamento:** o cancelamento e a devolução de venda quitada por
   adiantamento geram reembolso (ADR-0014), em vez de procurar `sale_payment` no caixa.
8. **Relatório de obrigações:** adiantamentos em aberto por pedido e por idade, para a
   equipe acompanhar encomendas atrasadas.
9. **Reserva do recebimento para o pedido:** o recebimento de compra vinculada a uma
   encomenda reserva a quantidade para aquele pedido, na mesma transação.

**Regras gerenciais definidas (ADR-0021):** a receita nasce em `shipped`; o adiantamento
entra no caixa e fica como obrigação de entrega, fora da receita e da DRE; a tarifa é
despesa do período da aprovação. A MAFA não tem contador, e a DRE do ERP é gerencial
(RN 11.7), não contábil.

## 5. Gateways de pagamento

### Requisito prioritário
Dinheiro disponível em até 1 dia útil, para Pix e cartão.

### Comparação

Fontes consultadas em 01/12/2026. **Taxas e prazos mudam e há divergências entre
páginas: todos os valores são indicativos e precisam de proposta comercial por escrito.**

| Critério | InfinitePay | NuPay for Business | Efí Bank |
| --- | --- | --- | --- |
| Produto | Checkout Integrado: link de pagamento criado por API, com tela hospedada | Pagamento pelo app Nubank, por API de sessão de checkout | APIs de Pix (cobrança imediata e com vencimento) e de cobranças (cartão, boleto, link) |
| Quem pode pagar | Qualquer cliente | **Só clientes pessoa física do Nubank** | Qualquer cliente |
| Pix | Sim, na tela hospedada; segundo terceiros, a API não devolve o QR Code | Sim, como forma do app Nubank | Sim, com QR Code e "copia e cola" pela API |
| Cartão | Sim, na tela hospedada | Crédito do Nubank, pelo app | Sim, com tokenização em JavaScript |
| Webhooks | Sim (pago, estornado, cancelado), com URL definida por link. Terceiros relatam que não há assinatura, então a confirmação exige `payment_check` | Callback de mudança de estado **sem o estado no corpo**; sem aviso de sessão expirada | Sim. Webhook Pix com certificado (mTLS); o webhook de cartão aparece pouco documentado |
| Consulta de transação | Sim (`payment_check`) | Sim, por endpoint de sessão | Sim |
| Idempotência | Não documentada | Não encontrada | Não encontrada como cabeçalho; o Pix usa `txid` definido pelo integrador |
| Sandbox | Não encontrado | Não confirmado | Sim; Pix simula estados (até R$ 10,00 confirma) |
| Taxas indicativas | Pix 0%; crédito à vista 4,20% (D+1) a 5,49% (na hora), com valores divergentes entre páginas | Até 0,99% + R$ 0,20 por transação, segundo o site | Pix 1,19% via API; crédito à vista 3,49% (página possivelmente desatualizada) |
| Liquidação | Pix na hora; cartão na hora ou D+1, conforme o plano | Até 1 dia útil, pelo regulamento NuPay | Pix na hora; **cartão até 30 dias**, com antecipação paga |
| Estorno | Evento de estorno no webhook; estorno por API não confirmado | Não confirmado | Devolução Pix por API; a tarifa original não é devolvida (comunidade Efí) |
| Conciliação | Não confirmada por API | Não confirmada | Extratos e consultas por API |
| Entrada | Conta InfinitePay | **Lista de espera** para lojistas | Conta Efí |

### Leitura técnica
- **InfinitePay:**
  - é o único candidato que atende D+1 no cartão sem antecipação, segundo as próprias
    páginas;
  - a API é simples e hospedada;
  - o webhook sem assinatura obriga a confirmar cada notificação pela consulta, o que o
    ADR-0007 já exige;
  - faltam sandbox e estorno por API confirmados.
- **NuPay for Business:**
  - não atende quem não é cliente Nubank, então não serve como único gateway;
  - serve como meio adicional;
  - exige lista de espera.
- **Efí Bank:**
  - tem a API mais madura e documentada (Pix com webhook, sandbox, devolução, extratos);
  - o cartão liquida em cerca de 30 dias, o que fere o requisito prioritário sem
    antecipação;
  - forte candidato para o Pix.

**Hipótese a validar comercialmente, não uma decisão:** InfinitePay como provedor principal
de cartão (e possivelmente Pix), Efí como alternativa de Pix com melhor API, e NuPay como
meio adicional futuro. A arquitetura do ADR-0007 permite começar com um e somar outro.

### Revisão de 11/12/2026 (preparação da Fase 4)

A comparação acima foi refeita com seis provedores, lendo as páginas de tarifas e a
documentação técnica de cada um. **As taxas continuam indicativas:** várias páginas do
mesmo provedor divergem, nenhuma traz data, e todas dizem que o contrato pode mudar os
valores. As condições da conta da MAFA na InfinitePay foram confirmadas em 22/12/2026
([ADR-0024](decisions/0024-infinitepay-como-provedor-de-pagamento.md)).

**Taxas para venda online, crédito à vista, em pagamento único:**

| Provedor | Pix | Crédito em até 1 dia útil | Crédito sem antecipação | Fonte |
| --- | --- | --- | --- | --- |
| InfinitePay | Grátis | **4,20%** (1 dia útil); 5,49% na hora | 2,29% a 2,89%, em 30 dias, só acima de R$ 20 mil por mês | Tabela oficial (`/.well-known/taxas.md`) |
| Mercado Pago | 0,99% | 4,98% na hora; vendedor novo pode começar em 7 dias | 3,99% em 30 dias | Páginas comerciais; a tabela de ajuda recusou a leitura |
| PagBank | 1,89% | 4,99% na hora | 3,19% a 3,99% em 30 dias | Blog oficial, sem data |
| Efí Bank | 1,19% (API) | Não existe; antecipação de 1,29% por parcela | 3,49%, em até 31 dias | Tabela oficial (`sejaefi.com.br/tarifas`) |
| Asaas | Não confirmado na página lida | Não existe; antecipação a partir de 1,25% ao mês, em 2 dias úteis | 2,99% (1,99% + R$ 0,49 nos 3 primeiros meses), em 32 dias | Páginas oficiais, divergentes entre si |
| Pagar.me | Não publicada | Não publicada | Não publicada | Só por proposta comercial |

**Critérios técnicos:**

| Critério | InfinitePay | Mercado Pago | Efí Bank | Asaas | Pagar.me |
| --- | --- | --- | --- | --- | --- |
| Tela de pagamento | Hospedada (link), sem iframe e sem personalização | Hospedada ou transparente | Transparente ou link | Hospedada ou transparente | Hospedada ou transparente |
| QR Code Pix pela API | Não | Sim | Sim | Sim | Sim |
| Webhook assinado | **Não**; confirmar pela consulta (`payment_check`) | Sim (`x-signature`, HMAC) | Pix com mTLS; cobrança manda só um token, e o estado vem da consulta | Token fixo no cabeçalho | Não encontrado |
| Evento de liquidação | Sim (`settled`) | Relatório de liberações | Não encontrado | Sim | Recebíveis por API (`/payables`) |
| Sandbox | **Não**; teste com pagamento real a partir de R$ 1,00 | Sim, com contas e credenciais de teste | Sim, com cenários por final de cartão e Pix até R$ 10,00 | Sim, com simulação de pagamento e estorno | Sim (chaves de teste) |
| Estorno por API | **Não**; só pelo app ou pela conta web | Sim, total e parcial, até 180 dias | Cartão sim (parcial até 90 dias); devolução Pix não confirmada | Sim, total e parcial, cartão e Pix | Sim (estados de estorno parcial) |
| Idempotência | Não documentada | Cabeçalho de idempotência (não confirmado na leitura) | `txid` e `idEnvio` | `id` do evento | Não confirmada |

**Leitura:**
- **Só a InfinitePay entrega o requisito prioritário com o menor custo.** O Pix é grátis e
  o cartão cai em 1 dia útil por 4,20%. Os outros chegam a D+1 no cartão só pagando
  "na hora" (4,98% a 5,49%) ou antecipação.
- **O preço da InfinitePay é a API mais limitada:** sem assinatura, sem sandbox, sem
  estorno por API e sem QR Code próprio. Nenhum desses pontos bloqueia, porque o ADR-0007
  já exige a consulta ao provedor antes de aceitar qualquer aviso, e o ADR-0014 já prevê
  o estorno manual. O site leva o cliente para a página da InfinitePay e volta depois do
  pagamento.
- **O Mercado Pago é a melhor alternativa técnica** (webhook assinado, sandbox e estorno por
  API), por cerca de 50% a mais em tarifas no cenário abaixo. Fica como segundo provedor,
  se a InfinitePay recusar a MAFA ou mudar as condições.
- **Efí e Asaas** têm boas APIs, mas o cartão leva cerca de um mês. Ficam fora enquanto o
  requisito de 1 dia útil valer.
- **PagBank** cobra mais que a InfinitePay nos dois meios, e **Pagar.me** não publica
  preço. Nenhum dos dois ganha em algum critério.

**Simulação de custo mensal.** Hipótese para comparar, não um dado da MAFA: ticket médio
de R$ 200,00 (o do exemplo da seção 4), 60% dos pedidos em Pix e 40% em crédito à vista,
tudo disponível em até 1 dia útil. No Asaas, a antecipação de um mês e um Pix de R$ 1,99
(não confirmado).

| Provedor | Custo por pedido | 30 pedidos por mês | 80 pedidos por mês |
| --- | --- | --- | --- |
| InfinitePay (cartão em 1 dia útil) | R$ 3,36 | R$ 100,80 | R$ 268,80 |
| Asaas (cartão antecipado) | R$ 4,59 | R$ 137,58 | R$ 366,88 |
| Mercado Pago (cartão na hora) | R$ 5,17 | R$ 155,16 | R$ 413,76 |
| Efí (cartão antecipado) | R$ 5,25 | R$ 157,56 | R$ 420,16 |
| PagBank (cartão na hora) | R$ 6,26 | R$ 187,80 | R$ 500,80 |

O parcelado muda bastante a conta: na InfinitePay, 3x custa 7,01%, 6x custa 9,67% e 12x
custa 16,66%.
Por isso o parcelamento é uma decisão do plano (D28).

**Recomendação:** InfinitePay como provedor único na Fase 4, para Pix e cartão, no plano
de 1 dia útil, confirmada pelas condições da conta da MAFA (ADR-0024). O Mercado Pago fica documentado como
segundo provedor, sem implementação agora.

### O que se verifica na documentação e o que depende de negociação

| Verificável na documentação técnica | Depende de negociação comercial |
| --- | --- |
| Endpoints de criação e consulta | Taxa final por meio e parcela |
| Formato e assinatura do webhook | Plano de liquidação (na hora, D+1) e custo |
| Existência de sandbox | Taxa de antecipação |
| Estorno total e parcial por API | Tarifa de estorno e devolução da tarifa original |
| Extrato e conciliação por API | Limites de valor e de volume |
| Idempotência (`txid`, chave ou nenhuma) | Aceite da MAFA como lojista (NuPay) |
| Parcelamento disponível | Repasse de juros de parcelamento |

### Interface de abstração proposta (descrição, sem código)

O módulo de pedidos conhece apenas a porta `ProvedorDePagamento`. Cada provedor implementa
um adaptador, e os tipos usados pelo pedido nunca carregam campos específicos de um
provedor.

| Operação | Entrada | Saída | Observação |
| --- | --- | --- | --- |
| `criarCobranca` | Número do pedido, valor, meio (Pix ou cartão), parcelas, dados mínimos do pagador, URL de retorno | Id externo, URL ou QR Code para pagar, expiração | Usa o número do pedido como referência externa no provedor |
| `consultarTransacao` | Id externo | Estado normalizado, bruto, tarifa, líquido, data de aprovação, data prevista de liquidação | É a fonte de verdade: toda notificação passa por aqui |
| `interpretarNotificacao` | Corpo, cabeçalhos | Id externo e tipo de evento, ou "inválida" | Valida a assinatura quando o provedor oferece; nunca decide o estado sozinho |
| `solicitarEstorno` | Id externo, valor, chave idempotente | Id do estorno, estado | Opcional por provedor; sem suporte, devolve "manual" (ADR-0014) |
| `listarLiquidacoes` | Período | Lista de liquidações com bruto, tarifa e líquido | Usado na conciliação; opcional por provedor |
| `capacidades` | — | Meios suportados, estorno parcial, sandbox, assinatura | Permite ao pedido saber o que o provedor faz |

**Estado normalizado:** `pending`, `approved`, `refused`, `expired`, `refunded`,
`partially_refunded`, `chargeback`. A liquidação é um fato separado (`settled_at`), não um
estado.

## 6. Roadmap atualizado

A coluna "Paralelo com" indica o que pode correr ao mesmo tempo. "Depende de" indica o que
precisa estar pronto antes.

| ID | Frente | Entrega | Depende de | Paralelo com |
| --- | --- | --- | --- | --- |
| P0 | Pré-requisitos | Regras contábeis gerenciais (ADR-0021, concluído); obrigação de nota fiscal; propostas comerciais dos gateways; listas e escalas da curadoria; preço por canal | — | Tudo que não depende dele |
| P1 | Pré-requisitos | Confirmar como a API roda no Vercel e se há job agendado disponível | — | P0 |
| S1 | Segurança e integração | Credencial de canal, guard, escopos, RLS, limite de requisições, cabeçalhos de segurança, log com correlação | — | N1, N2 |
| S2 | Segurança e integração | Idempotência obrigatória nas rotas de canal | S1 | N1 |
| N1 | Núcleo de estoque | Trava de saldo e `CHECK` não negativo; reserva com expiração; reserva por item | — | S1, N2 |
| N2 | Núcleo financeiro | `confirmed_at` e relatórios por confirmação; validação de preço e limite de desconto; taxa real por pagamento | — | S1, N1 |
| N3 | Núcleo financeiro | Adiantamento de cliente, novas origens de caixa, confirmação quitada por adiantamento, cancelamento com adiantamento | N2 e ADR-0021 | C1 |
| C1 | Catálogo | Variações gerenciáveis, custo por variação, imagens, slug, descrição, publicação por canal, rotas de catálogo de canal sem custo | S1 | N3 |
| C2 | Catálogo | Fracionamento de decants | C1 e N1 | O1 |
| C3 | Catálogo | Área atendida, prazo, custo logístico estimado, promoções com período | C1 | O1, C2 |
| O1 | Inteligência olfativa | Ficha olfativa, listas de domínio, referências com tipo, telas de curadoria, carga inicial | C1 e P0 (curadoria) | C2, C3 |
| D1 | Pedidos | Pedido online, número, referência externa, endereço, CPF, canal `site`, criação, consulta e cancelamento pelo canal | S2, N1, N2, C3 | O1 |
| D2 | Pedidos | Encomenda: vínculo com compra, reserva do recebimento, obrigações em aberto | D1 e N3 | E1 |
| G1 | Pagamentos | Porta de pagamento e adaptador falso para testes; registro de pagamento externo; conta a liquidar e liquidação | D1 e N3 | D2, E1 |
| G2 | Pagamentos | Adaptador do primeiro provedor escolhido | G1 e P0 (gateway) | E1 |
| R1 | Pagamentos | Reembolsos manuais assistidos | G1 | G2 |
| E1 | Eventos | Outbox, despachante agendado, webhooks assinados, eventos de pedido e catálogo, expiração de reservas pelo job | D1 e P1 | D2, G1 |
| X1 | Conexão com o e-commerce | Trocar a camada de dados do protótipo pelas rotas de canal; remover o frete do checkout; inbox idempotente | C1, O1, D1, G2, E1 | — |
| T1 | Testes | Testes de contrato das rotas de canal, isolamento entre empresas, não vazamento, concorrência e E2E do pedido | Cada etapa traz os seus; T1 fecha a regressão completa | X1 |
| L1 | Piloto | Homologação com o provedor em sandbox ou valor baixo, pedidos reais limitados, conciliação diária | T1 e P0 (nota fiscal) | — |

**Caminho crítico:** S1 → S2 → D1 → G1 → G2 → X1 → T1 → L1, com N2 → N3 e C1 → C3 →
D1 entrando antes de D1 e G1.

**Pode começar já, sem esperar decisões externas:** S1, N1, N2 e C1.

### Fases de execução

As etapas acima são agrupadas em fases, definidas pelo proprietário e executadas uma por vez
no ciclo descrito no início deste documento.

| Fase | Nome | Etapas | Situação |
| --- | --- | --- | --- |
| 0 | Validação final dos ADRs e do planejamento | Revisão, P1, ADR-0015 a 0017 | Concluída (01/12/2026) |
| 1 | Fundação do e-commerce e integridade do ERP | S1, S2, trava de estoque (N1), `confirmed_at` (N2), homologação, esqueleto de `apps/storefront` | Concluída (07/12/2026) |
| 2 | Catálogo e inteligência olfativa | C1, C2, O1, preço por canal, ADR-0018 | Concluída (07/12/2026) |
| 3 | Preços, disponibilidade e pedidos | C3, N3, D1, D2, E1, validação de preço, reserva por item e expiração | Concluída (PRs #39 a #46) |
| 4 | Gateway de pagamentos | G1, G2, R1 | Em produção (22/12/2026); cartão ainda não validado com pagamento real |
| 5 | Integração com o e-commerce | X1 | Em andamento (plano aprovado em 23/12/2026) |
| 6 | Testes, homologação e piloto | T1, L1 | Não iniciada |

### Critérios de aceite por fase

**Comuns a todas as fases:**
- CI verde: tipos, lint, build, testes unitários e de integração, incluindo multiempresa e
  RLS.
- Toda tabela nova com `company_id`, índice composto, RLS e teste de isolamento entre
  empresas.
- Migrations aditivas, aplicadas primeiro na homologação, com o caminho de volta descrito.
- Nenhuma regressão nas rotas e telas existentes. A suíte atual passa sem mudar
  expectativas, salvo mudança aprovada.
- `docs/data/data-dictionary.md`, ADRs, este roadmap e `docs/project-update-log.md`
  atualizados.
- Branch e PR próprios da fase, revisados pelo proprietário antes do merge.

**Fase 1 — Fundação do e-commerce e integridade do ERP**
- ADR-0015, 0016 e 0017 aceitos e K1 a K5 incorporados (feito na Fase 0).
- Homologação:
  - base separada da produção, sem dados pessoais reais;
  - deploy de prévia apontando para ela;
  - processo descrito no runbook.
- Credencial de canal: criar, listar e revogar pela área administrativa, com segredo só em
  hash e auditoria.
- Rotas de canal:
  - credencial de outra empresa não enxerga nada;
  - token de usuário recebe 401 no canal e vice-versa;
  - escopo ausente recebe 403;
  - credencial revogada é recusada na requisição seguinte.
- Idempotência obrigatória nas rotas de canal, com teste de duas requisições simultâneas
  iguais: um efeito e a mesma resposta.
- Limite de requisições efetivo entre instâncias, com teste.
- Cabeçalhos de segurança ativos; log com id de correlação.
- Trava de estoque:
  - teste com duas confirmações simultâneas da última unidade, em que só uma passa;
  - `CHECK` no banco respeitando `allow_negative_stock`.
- `confirmed_at` na venda:
  - preenchido nas vendas existentes;
  - relatórios e DRE usam a nova data;
  - os totais de um período da base de demonstração são idênticos antes e depois.
- `apps/storefront`:
  - compila no CI e tem projeto Vercel e banco próprios;
  - tem `AGENTS.md` próprio;
  - chama `GET /storefront/ping` com credencial de homologação.
- Código-fonte do protótipo trazido para `apps/storefront/prototype/`, sem build, prints,
  zips nem scripts de teste.

**Fase 2 — Catálogo e inteligência olfativa**
- Preço por canal decidido e ADR-0018 aceito.
- Variações: criar, editar e inativar, com atributos estruturados.
- Custo por variação, com testes de CMV de venda, kit e devolução iguais aos atuais para
  produtos de variação única.
- Telas de produto, nova venda, nova compra e kit funcionando com várias variações.
- Imagens múltiplas, slug único, descrição e publicação por canal; `image_url` mantido como
  imagem principal.
- Fracionamento: o exemplo do ADR-0006 bate em estoque, volume e custo; a reversão de decant
  vendido é recusada.
- Ficha olfativa completa, com referências de tipo obrigatório; só a ficha aprovada sai no
  canal.
- Carga inicial dos 39 produtos do protótipo em homologação.
- Rotas de catálogo e detalhe do canal, com teste que falha se houver custo, margem,
  fornecedor ou saldo exato.

**Fase 3 — Preços, disponibilidade e pedidos**
- Gatilho da receita e adiantamento definidos (ADR-0021, 08/12/2026).
- Área atendida, prazo e custo logístico configuráveis; CEP fora recusado; total sem frete.
- Promoção com período e preço de referência dos últimos 30 dias.
- Pedido online:
  - número legível, referência externa única, endereço e canal `site`;
  - preço recalculado no ERP;
  - preço divergente recusado com os valores atuais.
- Reserva por item com expiração preguiçosa (K5); disponibilidade só por estado (K2).
- Adiantamento: o exemplo da seção 4 passa de ponta a ponta, para produto disponível e por
  encomenda.
- Estados do pedido batendo com `SaleStatus`, conforme a tabela do ADR-0012.
- Outbox:
  - gravada na mesma transação;
  - rollback não cria evento;
  - retry até o sucesso;
  - evento falho visível;
  - webhook assinado.

**Fase 4 — Gateway de pagamentos**
- Provedor escolhido com as condições comerciais registradas (ADR-0024).
- Porta de pagamento com adaptador falso e testes de contrato; o módulo de pedidos não
  importa nada do provedor.
- Notificação repetida gera um único efeito; valor divergente nunca confirma; toda
  notificação é conferida pela consulta ao provedor.
- Conta "a liquidar" e liquidação por transferência sem efeito em resultado.
- Bruto, tarifa real e líquido registrados; a DRE usa a tarifa real.
- Reembolso total e parcial, sem ultrapassar o pago e sem duplicar.
- Pix e cartão validados no ambiente de teste do provedor ou com valores baixos reais.

**Fase 5 — Integração com o e-commerce**
- O site lê catálogo, ficha, disponibilidade e preço só pela API de canal, com cache
  revalidado por evento.
- Checkout cria pedido e cobrança reais em homologação, sem linha de frete.
- Inbox idempotente.
- Conta do consumidor e link de acompanhamento conforme o ADR-0017.
- As 6 jornadas do protótipo passam contra a homologação, em 320, 390, 768 e 1440 px.
- Credencial de canal e chaves do provedor só no servidor do site, verificado no bundle do
  navegador.

**Fase 6 — Testes, homologação e piloto**
- E2E do pedido completo, para produto disponível e por encomenda, no CI.
- Revisão de segurança das rotas de canal.
- Checklist de LGPD e políticas publicadas (privacidade, trocas, arrependimento).
- Pedido online emite o recibo do ERP (ADR-0004), sem nota fiscal, por decisão do
  proprietário (seção 8).
- Plano de volta testado: revogar a credencial desliga o canal sem afetar o ERP.
- Piloto com pedidos reais limitados e conciliação diária entre provedor, ERP e site, sem
  divergência no período combinado.

### Plano da Fase 2 (aprovado em 07/12/2026)

O proprietário aprovou o plano e as decisões abaixo ("Aprovo tudo", 07/12/2026). Concluída em
07/12/2026 (seção 9).

**Entregas, em seis PRs:**
- **A:** ADR-0018 e ADR-0019.
- **B:** variações gerenciáveis, custo e preço por variação, telas com seletor de variação.
- **C:** imagens múltiplas, slug, descrição, linha da fragrância e publicação por canal.
- **D:** ficha olfativa, listas de domínio e telas de curadoria.
- **E:** fracionamento de decants.
- **F:** rotas de catálogo do canal e carga dos 39 produtos do protótipo em homologação.

Ordem: A, depois B, depois C e D em paralelo, depois E e F.

**Decisões:**

| # | Decisão | Onde fica registrada |
| --- | --- | --- |
| D1 | O site usa o preço da loja, a menos que a variação tenha um preço próprio do site. O custo é um só, por variação | ADR-0018 |
| D2 | Promoções com período, preço de referência de 30 dias e Momentos: só o ADR nesta fase; implementação na Fase 3 (C3) | ADR-0018 |
| D3 | O custo médio passa a ser por variação. Uma migration confere o histórico e preenche a variação nas linhas antigas que estiverem sem ela | este plano |
| D4 | Tipos de variação em lista fixa (`frasco`, `decant`, `splash`, `spray`, `locao`), com volume em ml obrigatório | ADR-0019 |
| D5 | Fracionamento: perda como custo da operação, com linha própria na DRE (ADR-0021); frasco aberto não volta a ser vendido inteiro; frasquinho e embalagem entram no custo do decant só quando cadastrados; perda informada a cada operação | este plano (pontos pendentes do ADR-0006) |
| D6 | Listas e escalas da curadoria começam com as do protótipo, em tabelas; só o proprietário aprova a ficha | ADR-0019 |
| D7 | Conteúdo editorial do protótipo, gênero e nome em árabe entram no ERP | ADR-0019 |
| D8 | Carga dos 39 produtos por script, só em homologação, enriquecendo os de mesmo SKU sem mexer em preço, custo nem estoque | ADR-0019 |
| D9 | Referências a marcas de terceiros só saem no canal com ficha aprovada e liberação nas configurações, que começa desligada até a validação jurídica | ADR-0019 |
| D10 | As rotas de catálogo do canal não mostram saldo nesta fase; a disponibilidade, só como estado, chega na Fase 3 (K2) | este plano |

**Pré-requisito antes da primeira migration em homologação:** conferir os donos das tabelas
no Neon. Na montagem da homologação, uma tabela tinha dono diferente do papel da
`DIRECT_URL`.

### Plano da Fase 3 (aprovado em 08/12/2026)

O proprietário aprovou o plano e as decisões abaixo ("Aprovo tudo", 08/12/2026).

**Entregas, em oito PRs:**
- **A:** ADR-0022 (modelagem do pedido online, reserva por item e disponibilidade) e este
  plano.
- **B:** entrega: área atendida por faixas de CEP, prazo de 5 a 10 dias úteis, custo
  logístico estimado nas configurações, consulta de CEP pelo canal e margem do site com o
  custo logístico.
- **C:** promoções com período por variação e canal, sem sobreposição; preço de referência
  dos últimos 30 dias calculado pelo ERP; o canal recebe só o preço final e a referência.
- **D:** canal `site` na venda; preço recalculado no pedido do site e divergente recusado;
  reserva por item com validade e expiração preguiçosa; disponibilidade só por estado e
  limite por pedido; marcação "aceita encomenda" por variação.
- **E:** adiantamento do cliente e seus movimentos; origens de caixa `customer_advance` e
  `customer_refund`; confirmação quitada por adiantamento; cancelamento com reembolso
  (ADR-0014); relatório de obrigações; linha "Perdas no fracionamento" na DRE (ADR-0021).
- **F:** pedido online (ADR-0022): criação, consulta e cancelamento pelo canal; tela Pedidos
  no ERP com `preparing`, `shipped` e `delivered`; registro manual de pagamento recebido.
- **G:** encomenda: vínculo do item do pedido com a compra, reserva do recebimento para o
  pedido e prazo máximo destacado nas obrigações.
- **H:** outbox na mesma transação, despachante pelo Vercel Cron, webhooks assinados,
  eventos de pedido e catálogo, tela de eventos falhos e limpeza das reservas vencidas.

Ordem: A; depois B, C e D, que podem andar em paralelo; depois E, F, e por fim G e H.

**Decisões:**

| # | Decisão | Onde fica registrada |
| --- | --- | --- |
| D11 | Momentos do site ficam para a Fase 5. A Fase 3 entrega só promoção com período e preço de referência | este plano (adia o item 4 do ADR-0018) |
| D12 | Preço recalculado e validado só no pedido do site; a venda presencial continua com preço livre | ADR-0022 |
| D13 | Reserva do pedido não pago vale 30 minutos, configurável | ADR-0022 |
| D14 | Limite de 3 unidades por variação em cada pedido do site, configurável | ADR-0022 |
| D15 | Área atendida: Santo André, São Bernardo do Campo, São Caetano do Sul, Diadema, Mauá, Ribeirão Pires e Rio Grande da Serra | este plano (ADR-0011) |
| D16 | Número do pedido sequencial por empresa, a partir de 1001 | ADR-0022 |
| D17 | Até o gateway (Fase 4), a equipe registra no ERP o pagamento recebido, e o pedido passa a `paid` | ADR-0022 |
| D18 | Pedido misto (disponível e por encomenda) é um pedido só, com reserva por item | ADR-0022 |
| D19 | Encomenda com prazo máximo de 15 dias úteis; vencida, a equipe pode cancelar com reembolso integral | ADR-0022 |
| D20 | O custo logístico estimado (R$ 15,00) entra só na margem do preço do site; a margem da loja não muda | este plano (ADR-0011) |
| D21 | Eventos vão para o endereço de webhook configurado na credencial do canal; o recebimento no site é da Fase 5 | este plano (ADR-0013) |
| D22 | O job agendado exige o segredo `CRON_SECRET` no projeto Vercel da API, cadastrado pelo proprietário | este plano (ADR-0016) |

**Riscos:**
- O PR-E muda o financeiro: a suíte atual de vendas, caixa e DRE precisa passar sem mudar
  expectativas.
- Vendas `site` em rascunho ou reservadas por dias aparecem nas telas de venda e precisam de
  filtro.

### Plano da Fase 4 (aprovado em 11/12/2026)

O proprietário aprovou o plano e as decisões abaixo ("Aprovo tudo", 11/12/2026). A Fase 3
foi concluída antes (PRs #39 a #46, publicados pelo Release). Este plano parte da revisão dos
provedores (seção 5, "Revisão de 11/12/2026").

Em 22/12/2026 o proprietário confirmou as condições da conta InfinitePay que a MAFA já usa
(cartão em 1 dia útil, Pix na hora e sem taxa, taxas por parcela) e mudou o parcelamento sem
juros de 3x para 6x (D28). O [ADR-0024](decisions/0024-infinitepay-como-provedor-de-pagamento.md)
registra as condições e libera o PR-C. O que só se confirma com pagamento real está no
[roteiro](../operations/negociacao-gateway.md) e fica para o PR-E.

**Como fica o fluxo de pagamento:**
1. O cliente fecha o pedido no site. O pedido nasce `awaiting_payment`, com a reserva de
   30 minutos (D13).
2. O site pede ao ERP a cobrança do pedido pela API de canal. O ERP cria o link na
   InfinitePay, de uso único, que vence junto com a reserva, e devolve só a URL.
3. O cliente paga na página da InfinitePay e volta ao site.
4. A InfinitePay avisa o ERP. O ERP ignora o conteúdo do aviso e consulta o pagamento
   (`payment_check`). Só com a consulta confirmando, e com o valor cobrado igual ao do
   pedido, o pedido vai para `paid`, e o pagamento vira adiantamento na conta "InfinitePay a
   liquidar" (ADR-0007 e ADR-0021). De 7x em diante o cliente paga a taxa, e o valor pago
   pode ser maior que o cobrado.
5. O ERP transfere o líquido da conta "a liquidar" para a conta InfinitePay, sem efeito em
   resultado: no Pix, na aprovação; no cartão, no aviso de liquidação (`settled`).
6. A volta do cliente ao site também dispara a mesma consulta, então o pedido é confirmado
   mesmo se o aviso atrasar.

**Entregas, em cinco PRs:**
- **A:** ADR-0024 (provedor, onde fica a chamada, confirmação sem assinatura, estorno
  manual e tarifa) e a versão aprovada deste plano.
- **B:** pagamento externo sem provedor real:
  - tabela de pagamento externo (provedor, ids externos, estado normalizado, bruto, tarifa,
    líquido, aprovação e liquidação), única por empresa, provedor e id externo;
  - a porta `ProvedorDePagamento` (seção 5) e um adaptador falso para os testes;
  - conta "a liquidar" por provedor e liquidação por transferência;
  - tarifa do provedor como despesa do período da aprovação (ADR-0021);
  - o registro manual de pagamento (D17) continua, para Pix direto e para quando o
    provedor falhar.
- **C:** adaptador da InfinitePay:
  - criação do link com o número do pedido e o início do id da cobrança no `order_nsu`, porque
    um pedido pode ter mais de um link;
  - rota de aviso com um token secreto por empresa no endereço, porque o aviso não é
    assinado (D25);
  - consulta obrigatória antes de qualquer efeito; aviso repetido não gera novo efeito
    (inbox, ADR-0013);
  - valor cobrado e valor pago separados na porta do provedor, para o pagamento de 7x ou mais
    não virar divergência (ADR-0024, item 4);
  - valor divergente não confirma o pedido e aparece como pendência para a equipe;
  - liquidação do Pix na aprovação e do cartão pelo evento `settled`, e estorno conciliado pelo evento `refunded`.
- **D:** canal e telas:
  - rota de canal para pedir a cobrança e consultar o pagamento do pedido;
  - na tela Pedidos, o pagamento do pedido, as divergências e o atalho para registrar um
    estorno feito no app;
  - saldo "a liquidar" no financeiro;
  - chave da InfinitePay nas configurações de integrações, guardada como segredo e nunca
    exibida de novo.
- **E:** validação em homologação com pagamentos reais de R$ 1,00 em Pix e cartão,
  estorno pelo app conciliado no ERP, e o passo a passo no runbook.

Ordem: A; depois B; depois C e D, que podem andar em paralelo; por fim E. O B foi adiantado
para antes do A, porque não usa nada do provedor (11/12/2026).

**Decisões:**

| # | Decisão | Onde fica registrada |
| --- | --- | --- |
| D23 | Provedor único na Fase 4: InfinitePay, para Pix e cartão, no plano de 1 dia útil (condições da conta confirmadas em 22/12/2026). O Mercado Pago fica como segundo provedor, sem implementação | ADR-0024 |
| D24 | A chamada ao provedor fica no ERP, num módulo de pagamentos. O site recebe só a URL da cobrança e nunca tem a chave do provedor. O critério da Fase 5 sobre as chaves do provedor passa a valer para o ERP | ADR-0024 (fecha o item pendente do ADR-0007) |
| D25 | Aviso sem assinatura: o endereço do aviso leva um token secreto por empresa, e nada muda no ERP sem a consulta `payment_check` confirmar | ADR-0024 |
| D26 | Estorno feito pela equipe no app da InfinitePay e registrado no ERP como reembolso manual (ADR-0014); o evento `refunded` confere os dois | ADR-0024 |
| D27 | Tarifa: a real, quando o provedor informar; senão a da tabela contratada, cadastrada nas configurações e marcada como estimada, conferida todo mês com o extrato | ADR-0024 |
| D28 | Cartão em até 6x sem juros para o cliente, com a tarifa paga pela loja (alterada pelo proprietário em 22/12/2026; antes, 3x). A margem do site considera a tarifa de 6x (9,67%). De 7x a 12x a InfinitePay continua oferecendo, com a taxa paga pelo cliente | ADR-0024 |
| D29 | Sem desconto no Pix por enquanto. O Pix grátis aumenta a margem da loja, e o desconto pode ser ligado depois pelo próprio link | este plano |
| D30 | Sem sandbox: a homologação usa uma chave de API própria da conta real, com pagamentos de R$ 1,00 estornados pelo app | ADR-0024 |
| D31 | O link de pagamento é de uso único e vence junto com a reserva do pedido (30 minutos, D13). Pedido vencido não pode ser pago | ADR-0024 |

**Riscos:**
- **Sem sandbox:** os testes automáticos usam os exemplos de aviso da documentação, que
  pode mudar sem aviso. A validação real do PR-E é a única prova do contrato.
- **Tarifa real:** o aviso e a consulta não trazem a tarifa. A do cartão é sempre estimada
  pela tabela da conta, até a conferência do mês (D27).
- **Aviso perdido:** sem o aviso e sem a volta do cliente ao site, o ERP não consegue
  consultar o pagamento. A equipe registra à mão (D17).
- **Link vencido com pagamento:** se a InfinitePay aceitar pagamento depois de
  `valid_until`, o pedido já expirou. Esse pagamento entra como divergência, e a equipe
  estorna pelo app.
- **Mudança comercial:** a tabela da InfinitePay mudou mais de uma vez em 2026, segundo
  terceiros. A porta do ADR-0007 limita o custo de trocar de provedor ao PR-C.

### Plano da Fase 5 (aprovado em 23/12/2026)

O proprietário aprovou o plano e as decisões D32 a D45 ("Aprovo tudo", 23/12/2026). O
[ADR-0025](decisions/0025-conta-acompanhamento-e-dados-do-site.md) detalha as decisões do site. O
plano parte do código da `main` (`8eccfd9`), do protótipo V18 e dos ADRs 0005, 0008, 0011 a 0019, 0023 e
0024.

**Situação da Fase 4:** o Pix foi validado com pagamento real. O cartão, a liberação do
dinheiro do cartão, a venda em 7x ou mais e o link vencido não foram testados, por decisão do
proprietário. O critério "Pix e cartão validados" fica aberto. Começar a Fase 5 assim é uma
exceção à regra do ciclo e está na decisão D32.

**O que existe hoje:** o site é só a página "em construção", com o diagnóstico e o banco
próprio sem tabelas de negócio. O ERP já entrega ao canal o catálogo, a ficha, o preço, a
disponibilidade, a conferência de CEP, o pedido, o pagamento, o cancelamento e os avisos
assinados.

**O que falta na API de canal** (levantado no código):

| Falta | Efeito no site | PR |
| --- | --- | --- |
| A lista do catálogo só traz a família; a ficha completa sai produto a produto | Filtros, consultor, comparação e explorador precisam da ficha de todos os produtos de uma vez | B |
| Aprovar ou mudar uma ficha olfativa não gera `catalog.updated` | O site mostraria a ficha antiga até o cache vencer | B |
| O pedido responde sempre o prazo de entrega da empresa (5 a 10 dias úteis), mesmo com item por encomenda, que pode levar até 15 (D19) | O site prometeria um prazo errado | B |
| O pedido não aceita presente nem mensagem do cartão | A opção de presente do protótipo não chegaria à equipe | B |
| O pedido não aceita consentimento de marketing, e a origem `site` não existe | Critério do ADR-0017 | B |
| Não há como anonimizar um cliente no ERP | Critério do ADR-0017 | F |
| Não existe a entidade Momento | Item 4 do ADR-0018, adiado pela D11 | G |

**Como fica a compra no site:**
1. O site lê o catálogo no servidor, pela API de canal, e guarda em cache. O aviso
   `catalog.updated` renova o produto alterado. Sem aviso, o cache vence em 10 minutos.
2. O cliente monta a sacola sem precisar de conta. Antes do checkout, o site confere de novo
   preço, disponibilidade e CEP no ERP.
3. O cliente informa nome, e-mail, WhatsApp e endereço (CPF opcional) e confirma. O site
   envia o pedido com `Idempotency-Key`. Se o preço mudou, o ERP recusa, e o site mostra o
   preço novo antes de tentar de novo.
4. O site pede a cobrança e leva o cliente à página da InfinitePay. O checkout mostra que o
   pedido fica reservado por 30 minutos (D13).
5. Na volta, o site pede ao ERP para conferir o pagamento. Só a resposta `confirmed` mostra
   "pago". Em `pending`, a página diz que está confirmando e consulta de novo.
6. O cliente recebe por e-mail o link de acompanhamento, que abre sem login. O aviso
   `order.status_changed` atualiza a página e dispara o e-mail da mudança.

**Entregas, em oito PRs:**
- **A:** decisões registradas:
  - versão aprovada deste plano;
  - ADR-0025: conta por código, link de acompanhamento, e-mail, dados guardados no site,
    cache e recebimento de avisos.
- **B:** complementos do ERP e dos contratos:
  - rota de canal com a ficha olfativa aprovada de todos os produtos publicados;
  - `catalog.updated` também na aprovação e na mudança de ficha, e ao ligar ou desligar as
    referências;
  - prazo do pedido e da variação por encomenda separado do prazo normal;
  - presente e mensagem do cartão no pedido, visíveis na tela Pedidos;
  - consentimento de marketing no pedido, com a origem `site`.
- **C:** vitrine:
  - identidade visual do protótipo em componentes próprios do site;
  - início, catálogo com busca e filtros, página do produto e ajuda;
  - cliente da API de canal com `X-Request-Id`, cache e recebimento dos avisos assinados, com
    inbox idempotente;
  - páginas prontas para buscadores, mas ainda bloqueadas (`noindex`) até o lançamento.
- **D:** compra:
  - sacola, checkout, pagamento, volta do pagamento e acompanhamento pelo link;
  - e-mails do pedido;
  - limites contra abuso (D42).
- **E:** descoberta: consultor olfativo, sensações e explorador, comparação, decants com
  coleção e rituais. Tudo calculado no site, com a ficha que veio do ERP.
- **F:** conta e dados pessoais:
  - entrada por código no e-mail, pedidos, favoritos, perfil olfativo, diário, datas e
    preferências;
  - exportar e excluir a conta no site;
  - no ERP, anonimizar o cadastro do cliente, sem apagar vendas.
- **G:** Momentos: cadastro no ERP, rota de canal e páginas do site.
- **H:** validação em homologação: as 6 jornadas em 320, 390, 768 e 1440 px, teclado e
  leitor de tela, bundle sem segredo e um pedido real em Pix.

As 6 jornadas são compra, descoberta personalizada, explorador, comparação, experimentação
(decants) e retorno do cliente. Momentos não faz parte delas.

Ordem: A; depois B; depois C; D e E podem andar em paralelo depois do C; F depois do D; H
depois do F. G entra por último e pode ficar para depois do piloto sem atrasar o lançamento.

**Decisões:**

| # | Decisão | Onde fica registrada |
| --- | --- | --- |
| D32 | A Fase 5 começa com o cartão ainda não validado. Uma venda real no cartão é conferida antes de abrir o piloto (Fase 6) | este plano |
| D33 | O lançamento exige as 6 jornadas (PRs A a F e H). Momentos é o último PR e não bloqueia o lançamento | este plano (continua a D11) |
| D34 | E-mail pelo Resend, com remetente do domínio `mafastore.com.br`. O plano gratuito anunciado é de 3.000 e-mails por mês, até 100 por dia. O envio fica atrás de uma porta própria, para trocar de provedor sem mexer no resto | ADR-0025 |
| D35 | O site só envia e-mail de serviço: código de entrada, pedido recebido, pago, enviado, entregue e cancelado. Divulgação continua nas campanhas do ERP, só com consentimento | ADR-0025 |
| D36 | Código de entrada com 6 dígitos, válido por 10 minutos, de uso único e com até 5 tentativas. A sessão dura 30 dias | ADR-0025 |
| D37 | Link de acompanhamento com token secreto, válido até 90 dias depois da entrega ou do cancelamento, e revogável. Mostra número, itens, total, estado, cidade e prazo; nunca nome, contato, endereço ou CPF | ADR-0025 |
| D38 | O endereço de volta da InfinitePay leva um identificador próprio, de uso único, e nunca o token de acompanhamento, porque o provedor recebe esse endereço | ADR-0025 |
| D39 | O banco do site guarda e-mail, itens e número do pedido. Nome, endereço, CPF e WhatsApp seguem direto para o ERP e não ficam no site | ADR-0025 |
| D40 | Sacola e favoritos sem conta ficam no navegador e se juntam à conta quando o cliente entra | ADR-0025 |
| D41 | Presente sem custo: caixa sem preço e cartão com mensagem de até 200 caracteres. É um compromisso da equipe na hora de embalar | este plano |
| D42 | Contra pedidos falsos que prendem estoque: até 3 pedidos não pagos ao mesmo tempo por e-mail, limite de pedidos e de códigos por IP, com valores configuráveis | ADR-0025 |
| D43 | Coleção de decants com 3 a 6 itens, pela soma dos preços, sem desconto, como no protótipo. No ERP são itens comuns do pedido, com o limite da D14 | este plano |
| D44 | Consentimento de marketing em caixa separada e desmarcada, fora do aceite da compra | ADR-0025 (ADR-0017) |
| D45 | O domínio `mafastore.com.br` só aponta para o site novo no lançamento (Fase 6). Até lá, endereço do Vercel, sem buscadores | este plano (ADR-0015) |

**O que depende do proprietário:**

| O quê | Quando faz falta |
| --- | --- |
| ~~Aprovar este plano e as decisões D32 a D45~~ | Aprovado em 23/12/2026 |
| Fotos dos produtos e aprovação das fichas olfativas (sem ficha aprovada, a descoberta não tem o que mostrar) | Homologação: PR-C e PR-E. Produção: lançamento |
| Casar os SKUs do protótipo com os da MAFA, para a carga em produção | Lançamento |
| Criar a conta no Resend e cadastrar no DNS do domínio os registros que ele indicar (runbook, 2.4). Sem isso o site vende sem e-mail | Homologação do PR-D |
| Abrir a compra na homologação: `SITE_SECRET`, `CHECKOUT_ENABLED` e credencial com escopos de pedido (runbook, 2.3) | Homologação do PR-D |
| ~~Confirmar que a equipe embala presente com cartão (D41)~~ | Aprovado em 23/12/2026 |
| Número de WhatsApp e texto de atendimento da página de ajuda (o PR-C deixou textos provisórios e esconde o botão sem o número) | Homologação do PR-C; textos finais no lançamento |
| Privacidade, retenção, trocas e arrependimento, com validação jurídica | Lançamento |
| Uso de marcas de terceiros nas referências, com validação jurídica (segue desligado) | Não bloqueia |

**Riscos:**
- **Conteúdo antes do código:** sem fotos e fichas aprovadas, o site fica pronto e vazio. É o
  maior risco para a data do lançamento.
- **Avisos em homologação:** o Vercel Cron não roda em prévia, e o site de prévia pede login do
  Vercel. No PR-C, o envio é disparado à mão e o acesso do aviso ao site de prévia precisa ser
  resolvido e documentado. O vencimento do cache cobre a falta do aviso. *Resolvido no PR-C:* o
  aviso entra pelo *Protection Bypass for Automation* no endereço, só em homologação (runbook,
  "Avisos do ERP para o site").
- **Pagamento em homologação:** não há sandbox (D30). O teste usa Pix real de valor baixo, com
  estorno pelo app. Se o aviso da InfinitePay não alcançar a API de homologação, a confirmação
  vem pela volta do cliente ao site.
- **Estoque preso por robôs:** cada pedido não pago reserva estoque por 30 minutos. A D42 reduz
  o risco, mas não o elimina. O piloto acompanha pedidos expirados.
- **E-mail na caixa de spam:** domínio novo em envio costuma ter entrega pior no começo. O
  número e o link do pedido também aparecem na tela.
- **Dados fora do ERP:** o e-mail do cliente passa pelo provedor de e-mail, no exterior. Isso
  precisa constar na política de privacidade.

## 7. Riscos arquiteturais ainda não resolvidos
1. **Pedido misto:** a reserva atual é da venda inteira. Ainda falta decidir entre reserva
   por item e divisão do pedido.
2. **Datas dos relatórios:** mudar para `confirmed_at` altera números exibidos se o
   preenchimento das vendas antigas não for idêntico ao `created_at`.
3. **Custo por variação:** muda uma função usada por vendas e kits. Regressão em CMV é o
   maior risco técnico do catálogo.
4. **Job agendado no deploy atual:** sem ele, expiração de reservas e eventos não
   funcionam. Depende de P1.
5. **Webhook sem assinatura** em pelo menos um candidato: mitigado pela consulta
   obrigatória, mas aumenta latência e chamadas.
6. **Liquidação de cartão:** se o provedor escolhido não liquidar em D+1 sem custo, o
   requisito prioritário entra em conflito com a taxa.
7. **Preço único entre loja e site:** absorver a logística no preço pode afetar a venda
   presencial.
8. **Trabalho de curadoria:** o volume de dados olfativos pode atrasar o lançamento mais do
   que o código.
9. **Fiscal:** o proprietário decidiu vender online só com recibo (seção 8). Se o
   enquadramento da MAFA exigir nota em venda ao consumidor, o risco é legal, não técnico,
   e fica com o proprietário (ADR-0010).

## 8. Decisões que dependem de informação externa

| Decisão | Quem informa | Bloqueia |
| --- | --- | --- |
| ~~Gatilho da receita e tratamento do adiantamento~~ | Decidido pelo proprietário no ADR-0021 (a MAFA não tem contador) | — |
| ~~Obrigação de emitir nota fiscal no MVP~~ | Decidido pelo proprietário em 08/12/2026: por enquanto, sem nota; o pedido online usa o recibo do ERP, como a venda presencial | — |
| ~~Taxas, liquidação e aceite da InfinitePay (D23)~~ | Informado pelo proprietário em 22/12/2026, da conta que a MAFA já usa (ADR-0024) | — |
| Aviso de liquidação, link vencido, venda de 7x ou mais e taxa no estorno | Primeira venda real no cartão ([roteiro](../operations/validacao-infinitepay.md)) | Piloto (Fase 6) |
| ~~Assinatura de webhook, sandbox e estorno por API~~ | Confirmado na documentação em 11/12/2026 (seção 5): a InfinitePay não tem nenhum dos três, e o plano da Fase 4 contorna cada um | — |
| Listas de famílias, ocasiões, sensações e escalas | Curadoria MAFA | O1 |
| ~~Custo logístico estimado por pedido~~ | Informado pelo proprietário em 08/12/2026: R$ 10,00 a R$ 15,00 (transporte e embalagem de presente). Valor inicial da configuração: R$ 15,00, o teto da faixa, revisto pelas despesas reais de `frete` e `transporte` | — |
| Política de arrependimento e trocas | Jurídico e proprietário | R1, L1 |
| Uso de marcas de terceiros nas referências | Jurídico | O1 (publicação) |

## 9. Próxima etapa recomendada
A Fase 1 foi concluída em 07/12/2026: código na `main` (PRs #19 a #26), migrations e seed
aplicados em produção, homologação no ar com dados anonimizados e o site respondendo
`erp: ok` e `banco: ok` no diagnóstico, em homologação e em produção.

A Fase 2 foi concluída em 07/12/2026: código na `main` (PRs #28, #29 e #31 a #34, com o
pipeline de release do #30), migrations aplicadas primeiro em homologação e depois em
produção pelo Release, com backup no Neon antes de cada uma, e a carga dos 39 produtos do
protótipo feita na homologação (39 produtos inativos, 32 decants e 39 fichas em revisão).

Ficou para depois, de propósito:
- **publicar no site:** subir as fotos e a curadoria revisar e aprovar as fichas; até lá,
  as rotas do canal devolvem um catálogo vazio;
- **referências a marcas de terceiros:** a liberação existe e está desligada; só liga
  depois da validação jurídica (seção 8);
- **perda do fracionamento:** o custo fica registrado na operação; a linha "Perdas no
  fracionamento" na DRE foi definida no ADR-0021 e entra na Fase 3;
- **carga em produção:** antes, casar os SKUs do protótipo com os da MAFA. Na homologação,
  nenhum SKU coincidiu, então os produtos que já existiam não foram enriquecidos e alguns
  aparecem duas vezes (o real, ativo, e o do protótipo, inativo);
- disponibilidade por estado (K2), promoções e preço de referência de 30 dias (C3): Fase 3.

O gatilho da receita e o adiantamento foram definidos no ADR-0021 (08/12/2026). No mesmo
dia o proprietário decidiu vender sem nota fiscal, só com recibo, informou o custo logístico
(R$ 15,00 por pedido como valor inicial) e aprovou o plano da Fase 3 (seção 6, "Plano da
Fase 3").

A Fase 3 foi concluída com os PRs #39 a #46, publicados em produção pelo Release. A
próxima etapa é a Fase 4 (gateway): o plano está proposto na seção 6 ("Plano da Fase 4")
e foi aprovado em 11/12/2026. O PR-B (pagamento externo sem provedor real) está em produção,
o ADR-0024 fixou as condições da InfinitePay e o PR-C fez o adaptador. O PR-D fez as rotas
do canal e as telas, com a liquidação à mão do cartão. O PR-E validou o Pix com pagamento real
em 22/12/2026; o cartão fica para a primeira venda real, por decisão do proprietário.

A próxima etapa é a Fase 5 (integração do site). O plano está na seção 6 ("Plano da Fase
5") e foi aprovado em 23/12/2026. O PR-A registrou o ADR-0025. O PR-B trouxe os complementos
do ERP e dos contratos. O PR-C fez a vitrine: início, catálogo, produto e ajuda, com cache e
avisos assinados. Do protótipo, ficaram de fora a visão rápida e a lista do catálogo, porque a
página do produto já abre com tudo e a grade cobre o uso no celular. Depois do PR-C, os PRs D
(compra) e E (descoberta) podem andar em paralelo.

## Fontes consultadas (gateways)
- InfinitePay: [documentação do Checkout](https://www.infinitepay.io/checkout-documentacao),
  [Checkout Integrado](https://www.infinitepay.io/checkout),
  [Pix no site](https://www.infinitepay.io/blog/como-aceitar-pix-no-site),
  [integração em 5 passos](https://www.infinitepay.io/blog/integracao-infinitepay),
  [análise de terceiros](https://www.abacatepay.com/blog/infinitepay-tem-api),
  [issue sobre o webhook](https://github.com/alminidev/NIX/issues/8).
- NuPay for Business: [API de checkout](https://docs.nupaybusiness.com.br/checkout/docs/openapi/index.html),
  [regulamento NuPay](https://nubank.com.br/contratos/regulamento-nupay),
  [link de pagamento Nubank](https://www.idinheiro.com.br/negocios/link-de-pagamento-nubank/),
  [issue no repositório Pix do Bacen](https://github.com/bacen/pix-api/issues/560).
- Efí Bank: [webhooks Pix](https://dev.efipay.com.br/en/docs/api-pix/webhooks/),
  [cobranças imediatas](https://dev.efipay.com.br/en/docs/api-pix/cobrancas-imediatas/),
  [cartão](https://dev.efipay.com.br/en/docs/api-cobrancas/cartao/),
  [tarifas](https://sejaefi.com.br/tarifas),
  [taxas e prazos](https://sejaefi.com.br/central-de-ajuda/tarifas-e-prazos/tarifas-cobradas-pela-gerencianet),
  [taxas de estorno Pix (comunidade)](https://comunidade.sejaefi.com.br/discussao/taxas-estorno-pix-transferencias-api-20).

**Revisão de 11/12/2026:**
- InfinitePay: [tabela de taxas](https://www.infinitepay.io/.well-known/taxas.md),
  [documentação do Checkout](https://www.infinitepay.io/checkout-documentacao),
  [llms.txt](https://infinitepay.io/llms.txt).
- Mercado Pago: [webhooks](https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks),
  [contas de teste](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/additional-content/your-integrations/test/accounts),
  [cancelamentos e reembolsos](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/payment-management/cancellations-and-refunds/introduction),
  [relatório de liberações](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/additional-content/reports/released-money/introduction),
  [taxas do Checkout](https://www.mercadopago.com.br/blog/taxas-checkout-o-que-e-cobrado).
- Efí Bank: [tarifas](https://sejaefi.com.br/tarifas),
  [notificações de cobranças](https://dev.efipay.com.br/docs/api-cobrancas/notificacoes),
  [cartão](https://dev.efipay.com.br/docs/api-cobrancas/cartao),
  [webhooks Pix](https://dev.efipay.com.br/docs/api-pix/webhooks).
- Asaas: [cobrança por cartão](https://www.asaas.com/cobranca-cartao),
  [preços e taxas](https://www.asaas.com/precos-e-taxas),
  [eventos de webhooks](https://docs.asaas.com/docs/eventos-de-webhooks),
  [estornar cobrança](https://docs.asaas.com/reference/estornar-cobranca.md).
- Pagar.me: [webhooks](https://docs.pagar.me/docs/webhooks.md),
  [chaves de acesso](https://docs.pagar.me/docs/chaves-de-acesso.md),
  [recebíveis](https://docs.pagar.me/reference/retornando-receb%C3%ADveis.md).
- PagBank: [taxas de maquininha e vendas online (blog oficial)](https://blog.pagbank.com.br/taxa-de-maquininha-pagseguro-confira-os-valores-para-debito-credito-e-compras-parceladas).
