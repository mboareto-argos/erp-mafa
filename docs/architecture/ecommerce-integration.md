# Integração ERP × e-commerce MAFA Store — planejamento

> **Somente planejamento.** Este documento e os ADR-0005 a ADR-0014 registram decisões e
> análise. Nenhuma entidade, migration, endpoint, configuração ou regra de negócio foi
> alterada. Nenhuma implementação começa sem aprovação explícita do proprietário.

- **Base verificada:** branch `main`, commit `52972b6` (01/12/2026).
- **Auditoria completa anterior:** documento "MAFA Store — Auditoria do ERP e plano de
  integração com o e-commerce" (Claude Docs, fora do repositório).
- Este arquivo atualiza aquela auditoria nos pontos em que as decisões mudaram: frete
  gratuito em vez de frete fixo, decants por fracionamento, gateway ainda em aberto.

## 1. Mapa das decisões

| Consolidação | ADR no repositório | Título | Status |
| --- | --- | --- | --- |
| ADR-001 | [ADR-0005](decisions/0005-disponibilidade-e-encomendas.md) | Disponibilidade comercial e venda por encomenda | Aceito; reconhecimento de receita depende do contador |
| ADR-002 | [ADR-0006](decisions/0006-decants-por-fracionamento.md) | Decants por fracionamento | Aceito; rateio de perda e custos dependem de validação |
| ADR-003 | [ADR-0007](decisions/0007-gateway-de-pagamento.md) | Gateway desacoplado | Proposto: arquitetura aceita, provedor pendente |
| ADR-004 | [ADR-0008](decisions/0008-api-de-integracao-por-canal.md) | API de integração por canal | Aceito |
| ADR-005 | [ADR-0009](decisions/0009-catalogo-e-inteligencia-olfativa.md) | Catálogo e inteligência olfativa | Aceito; listas e escalas dependem da curadoria |
| ADR-006 | [ADR-0010](decisions/0010-nota-fiscal-fora-do-mvp.md) | Nota fiscal fora do MVP | Adiado; obrigação legal não concluída |
| ADR-007 | [ADR-0011](decisions/0011-entrega-gratuita-e-preco.md) | Entrega gratuita e custo no preço | Aceito; custo logístico estimado depende do comercial |
| ADR-008 | [ADR-0012](decisions/0012-pedidos-online.md) | Pedidos online | Aceito; modelagem adiada para a etapa de pedidos |
| ADR-009 | [ADR-0013](decisions/0013-eventos-e-sincronizacao.md) | Eventos e sincronização | Aceito; job agendado depende do deploy |
| ADR-010 | [ADR-0014](decisions/0014-cancelamentos-e-reembolsos.md) | Cancelamentos e reembolsos | Aceito; prazos legais dependem de validação |

A numeração segue a convenção do repositório (`NNNN-titulo.md`, a partir do último ADR
existente, ADR-0004). Os ADRs antigos não foram editados (`AGENTS.md`).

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

Itens da auditoria anterior reconferidos e **resolvidos**: o estorno de caixa grava
`type: 'out'` com valor negativo, e o saldo é a soma de `amount`
(`CashFlowService.getAccountBalance`). O sinal está correto.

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
| 6 | Confirmação (envio ou entrega) | Nenhuma entrada nova | −200,00 (consumido) | −1 (consome a reserva) | +200,00 | +120,00 | `confirm` existe, mas sempre registra entrada de caixa (C1, C7) |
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

**Validação externa obrigatória:** o momento de reconhecer a receita (envio ou entrega) e a
forma de apresentar o adiantamento devem ser confirmados com o contador. A DRE do ERP é
gerencial (RN 11.7), não contábil.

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
| P0 | Pré-requisitos | Validação com o contador (receita, adiantamento, nota fiscal); propostas comerciais dos gateways; listas e escalas da curadoria; preço por canal | — | Tudo que não depende dele |
| P1 | Pré-requisitos | Confirmar como a API roda no Vercel e se há job agendado disponível | — | P0 |
| S1 | Segurança e integração | Credencial de canal, guard, escopos, RLS, limite de requisições, cabeçalhos de segurança, log com correlação | — | N1, N2 |
| S2 | Segurança e integração | Idempotência obrigatória nas rotas de canal | S1 | N1 |
| N1 | Núcleo de estoque | Trava de saldo e `CHECK` não negativo; reserva com expiração; reserva por item | — | S1, N2 |
| N2 | Núcleo financeiro | `confirmed_at` e relatórios por confirmação; validação de preço e limite de desconto; taxa real por pagamento | — | S1, N1 |
| N3 | Núcleo financeiro | Adiantamento de cliente, novas origens de caixa, confirmação quitada por adiantamento, cancelamento com adiantamento | N2 e P0 (contador) | C1 |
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
9. **Fiscal:** vender online sem orientação contábil documentada é risco legal, não
   técnico (ADR-0010).

## 8. Decisões que dependem de informação externa

| Decisão | Quem informa | Bloqueia |
| --- | --- | --- |
| Momento da receita da encomenda e tratamento do adiantamento | Contador | N3 |
| Obrigação de emitir nota fiscal no MVP | Contador | L1 |
| Taxas, liquidação, estorno e aceite de cada gateway | Comercial dos provedores | G2 |
| Assinatura de webhook, sandbox e estorno por API | Suporte técnico dos provedores | G2 |
| Listas de famílias, ocasiões, sensações e escalas | Curadoria MAFA | O1 |
| Preço igual ou diferente entre loja e site; custo logístico estimado | Proprietário | C3 |
| Política de arrependimento e trocas | Jurídico e proprietário | R1, L1 |
| Uso de marcas de terceiros nas referências | Jurídico | O1 (publicação) |
| Execução da API no Vercel e job agendado | Configuração do Vercel | E1 |

## 9. Próxima etapa recomendada
Aprovar o início de **S1 (porta de integração)** e **N1 + N2 (blindagem do núcleo)**. Elas
não dependem de nenhuma informação externa, reduzem riscos que já existem hoje no ERP e
são pré-requisito de tudo o que vem depois. Em paralelo, colher as informações da seção 8
com contador, provedores e curadoria.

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
