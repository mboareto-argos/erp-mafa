# Registro de Atualizações e Retomada

Este documento é o ponto de passagem operacional entre agentes que trabalham no
ERP MAFA Store. Ele não substitui os documentos-fonte do projeto:

- Regras de negócio: `docs/product/business-requirements.md`
- Arquitetura e segurança: `docs/architecture/overview.md`
- Design e interação: `docs/product/design-system.md` e
  `docs/product/wireframes/wireframes.html`

Antes de iniciar qualquer bloco, o agente deve ler este registro, `AGENTS.md` e
os documentos-fonte acima. Ao concluir um bloco, deve atualizar este arquivo na
mesma alteração, antes de considerar o trabalho pronto.

## Como registrar um bloco

Acrescente uma entrada em ordem cronológica inversa usando este formato:

```md
### Bloco N — Nome do bloco

- **Período:** AAAA-MM-DD a AAAA-MM-DD
- **Status:** concluído | em andamento | bloqueado
- **Objetivo:** resultado esperado do bloco.
- **Modificado:** arquivos, módulos, migrations e contratos alterados.
- **Motivo:** problema, requisito ou decisão que justificou a mudança.
- **Validação:** comandos executados e resultado; testes que ainda faltam.
- **Pendências / retomada:** próximo passo concreto, riscos e decisões pendentes.
```

Não registrar segredos, tokens de acesso ou dados reais de clientes. Para decisões
arquiteturais permanentes, criar um ADR novo em vez de alterar ADRs existentes.

## Plano aprovado

| Bloco | Escopo | Condição para avançar |
| --- | --- | --- |
| 1 | Finalizar e revisar CRUD de Produtos, Clientes e Fornecedores | Fluxos ponta a ponta, contratos/documentação atualizados e validações aprovadas |
| 2 | Padronizar listagens: busca, paginação, estados e responsividade | Componentes reutilizáveis aplicados aos cadastros-base |
| 3 | Confiabilidade do build e base visual por tokens | Build Turbopack reproduzível e sem valores visuais fora dos tokens |
| 4 | RLS e isolamento multiempresa no banco | Migration, contexto seguro e testes de tenant aprovados |
| 5 | Auditoria e idempotência de comandos críticos | Cobertura ampliada e consulta de auditoria funcional |
| 6 | Interfaces dos fluxos de estoque, compras, vendas, financeiro e relatórios | Cada domínio entregue com permissões, estados e testes aplicáveis |

## Estado inicial — 2026-08-05

### Bloco 42 — Contato do cliente na página da InfinitePay

- **Período:** 2026-12-30 a 2026-12-30
- **Status:** em revisão
- **Objetivo:** o cliente não digitar de novo, no pagamento, o que já preencheu no site.
- **Modificado:** adaptador da InfinitePay (`customer` e `require_delivery_address: false`), porta
  do provedor, texto de privacidade da Ajuda e ADR-0028. Sem migration.
- **Motivo:** pedido do proprietário depois da compra de teste na homologação.
- **Validação:** testes de integração com servidor local, inclusive com os dados recusados. Ver o PR.
- **Pendências / retomada:** conferir na homologação, com um pedido novo, se a página vem
  preenchida e não pede o endereço.

### Bloco 41 — Variáveis do site no build

- **Período:** 2026-12-29 a 2026-12-29
- **Status:** concluído (PR 61 em produção)
- **Objetivo:** a compra abrir na homologação quando `CHECKOUT_ENABLED=true`.
- **Modificado:** `apps/storefront/turbo.json` (novo), teste `build-env.test.ts` e runbook. Sem
  migration.
- **Motivo:** o Turborepo escondia do build as variáveis não declaradas. `/sacola` e `/checkout`
  são geradas no build e saíam 404 mesmo com a variável no Vercel.
- **Validação:** build pelo Turborepo antes e depois, com a compra aberta e fechada. Ver o PR.
- **Pendências / retomada:** nenhuma; o proprietário abriu a sacola e o checkout
  na homologação e pagou um pedido (2026-12-30).

### Bloco 40 — Cabeçalho da página inicial do site

- **Período:** 2026-12-29 a 2026-12-29
- **Status:** concluído (PR 60 em produção)
- **Objetivo:** o título não ficar embaixo do cabeçalho na página inicial.
- **Modificado:** `apps/storefront/src/app/globals.css`. Sem migration.
- **Motivo:** sem perfume com foto e ficha publicada, a página usa a versão simples do destaque,
  e nela o título começava no topo da tela, embaixo do menu.
- **Validação:** medição e imagem no navegador, em 1468 px e 375 px. Ver o PR.
- **Pendências / retomada:** nenhuma.

### Bloco 39 — Release espera o banco do site acordar

- **Período:** 2026-12-29 a 2026-12-29
- **Status:** concluído (PR 59 em produção)
- **Objetivo:** o deploy não falhar porque o banco do site no Neon estava dormindo.
- **Modificado:** `scripts/release/wait-database.sh` (novo), `release.yml` (homologação e
  produção) e runbook. Sem migration e sem mudança nos apps.
- **Motivo:** a primeira tentativa de produção do PR 58 parou em "Migrations do site" (P1001
  após 5 s). Nada foi publicado, e a segunda tentativa passou.
- **Validação:** script testado com banco descartável: no ar, religado durante a espera, fora do
  ar, sem resposta, senha errada, URL malformada e parâmetros do Prisma. Ver o PR.
- **Pendências / retomada:** nenhuma; o passo rodou na homologação e na produção.

### Bloco 38 — Envio imediato dos eventos ao site

- **Período:** 2026-12-28 a 2026-12-28
- **Status:** em produção (PR 58, 2026-12-29); falta conferir o envio real na homologação
- **Objetivo:** o site receber as mudanças do ERP em segundos, sem depender do job de hora em hora.
- **Modificado:** `PrismaService` (aviso depois do commit), interceptor de transação,
  `ImmediateDispatchService`, `OutboxService`, despachante, dependência `@vercel/functions`,
  ADR-0027 e runbook. Sem migration.
- **Motivo:** ADR-0026, item 2: condição para ligar a compra em produção.
- **Validação:** testes de integração com receptor HTTP local (commit, rollback, falha, empresas
  isoladas, resposta não segurada); suíte da API. Ver o PR.
- **Pendências / retomada:** conferir na homologação o envio real no Vercel (`waitUntil`).

### Bloco 37 — Incidente: limite do banco no Neon

- **Período:** 2026-12-28 a 2026-12-28
- **Status:** concluído (PR 57 em produção)
- **Objetivo:** voltar o login em produção e impedir que o consumo do banco pare o ERP de novo.
- **Modificado:** `apps/api/vercel.json` (job de hora em hora), `PrismaService` e filtro de erros
  (banco fora responde 503), mensagem no web, `release.yml` e `neon-backup.sh` (backup só com
  migration pendente, 1 por ambiente), ADR-0026 e runbook.
- **Motivo:** o banco do ERP atingiu o limite de uso do Neon. O job de cada minuto não deixava o
  banco dormir, e a API caía ao iniciar sem ele.
- **Validação:** ver o PR.
- **Pendências / retomada:** acompanhar o consumo no painel do Neon. O envio imediato dos eventos
  (ADR-0026, item 2) é o Bloco 38.

### Bloco 36 — Fase 5: plano da integração do site

- **Período:** 2026-12-22 a 2026-12-24 (em andamento)
- **Status:** em andamento; plano e decisões D32 a D45 aprovados pelo proprietário em
  2026-12-23 ("Aprovo tudo")
- **Objetivo:** definir entregas, decisões e dependências para o site vender com os dados do ERP.
- **Modificado:**
  - **PR-A:** só documentação. `docs/architecture/ecommerce-integration.md`: seção 6,
    "Plano da Fase 5", com oito PRs (A a H) e as decisões D32 a D45; situação das fases 3 e 4;
    seções 8 e 9. ADR-0025 novo (conta, link de acompanhamento, e-mail, dados do site, cache e
    avisos).
  - **PR-B:** migration `20261223120000_site_order_extras` (só acrescenta). Canal:
    `GET /storefront/catalog/olfactory-profiles`; `delivery` em cada variação; pedido com
    `gift` e `marketingConsent`, e resposta com `gift`. O pedido guarda o prazo prometido na
    criação, porque o item por encomenda passa a `reserved` quando a mercadoria chega e o
    prazo encolheria. `catalog.updated` na ficha, nos termos olfativos e na liberação das
    referências. Web: presente na lista e no detalhe de Pedidos; origem "Site" no cliente.
  - **PR-C:** vitrine em `apps/storefront`: início, catálogo (busca em linguagem simples e
    filtros no endereço), produto e ajuda, com o CSS e os desenhos do protótipo V18 refeitos em
    componentes próprios. Cliente do ERP com `X-Request-Id` e contrato validado; cache de 10
    minutos com `unstable_cache`, renovado na hora quando vence e com o último valor conhecido se
    o ERP cair. `POST /api/webhooks/erp` com inbox (migration do site
    `20261224120000_webhook_inbox`). Fontes pelos pacotes `@fontsource`, sem depender do Google
    no build. Tudo segue com `noindex` (`src/lib/site.ts`).
  - **PR-D:** compra em `apps/storefront`: sacola no navegador, relida do ERP sem cache;
    checkout sem conta; pagamento e volta com identificador de uso único; página do pedido por
    link secreto, que o cliente pode trocar; e-mails do pedido pelo Resend; limites contra abuso
    em pedido, pagamento, sacola e CEP. Migration do site `20261227120000_orders`
    (`orders`, `payment_returns`, `order_emails`, `rate_limits`). A compra só abre com
    `CHECKOUT_ENABLED=true`: em produção o site segue vitrine até o piloto. O job Storefront do
    CI ganhou Postgres.
- **Motivo:** a Fase 4 está em produção com o Pix validado, e cada fase começa por um plano
  aprovado.
- **Validação:** lacunas da API de canal conferidas no código (contratos, catálogo, pedidos e
  outbox). PR-A sem testes, porque não tem código. PR-B: 72 testes
  unitários e 252 de integração da API (cenários multiempresa incluídos; dois ajustados e
  repetidos à parte), 141 da web, 17 do site, tipos, lint dos arquivos alterados e conferência
  no navegador (pedido com presente, encomenda e consentimento criado pela API do canal).
  PR-C: 53 testes do site, tipos, lint, build e bundle sem credencial; conferência no navegador
  em 320, 390, 768 e 1440 px com os 39 produtos do protótipo; ciclo real com o ERP local (preço
  mudado, aviso assinado entregue, preço novo na visita seguinte) e ERP desligado.
  PR-D: 81 testes do site (17 de pedido em Postgres real, com corrida de pedidos e resposta
  perdida), tipos, lint, build e bundle sem credencial; compra completa no navegador em 320,
  390, 768 e 1440 px com o ERP local e um provedor de pagamento e um Resend falsos. Não
  conferido: envio real pelo Resend e pagamento real a partir do site.
- **Pendências / retomada:** PR-E (descoberta) e PR-F (conta). Do proprietário: Resend, DNS e
  variáveis da compra na homologação (runbook, 2.3 e 2.4); credencial do site com escopos de
  pedido; número do
  WhatsApp, textos da ajuda, `STOREFRONT_DIRECT_URL` no GitHub e webhook configurado (runbook,
  "Avisos do ERP para o site"). O
  cartão da Fase 4 segue sem validação real (D32).

### Bloco 35 — Fase 4: comparativo de provedores e plano do gateway

- **Período:** 2026-12-11 a 2026-12-22 (em andamento)
- **Status:** em andamento; plano e decisões D23 a D31 aprovados pelo proprietário em
  2026-12-11 ("Aprovo tudo"); condições da InfinitePay confirmadas em 2026-12-22; PR-B em
  produção
- **Objetivo:** preparar a escolha do provedor de pagamento e o plano da Fase 4.
- **Modificado:** só documentação.
  - `docs/architecture/ecommerce-integration.md`: seção 5, "Revisão de 11/12/2026", com
    seis provedores (InfinitePay, Mercado Pago, PagBank, Efí, Asaas e Pagar.me), taxas,
    critérios técnicos e simulação de custo; seção 6, "Plano da Fase 4", com o fluxo de
    pagamento, cinco PRs (A a E) e as decisões D23 a D31; seções 8 e 9 e fontes
    atualizadas.
  - `docs/operations/negociacao-gateway.md`: mensagem pronta para a InfinitePay e o que
    cada resposta decide.
- **Motivo:** a Fase 4 começa pela escolha do provedor com proposta por escrito (critério da
  fase). A revisão confirmou que só a InfinitePay entrega o cartão em 1 dia útil sem pagar
  "na hora", e que a API dela não tem assinatura, sandbox nem estorno.
- **Validação:** leitura das páginas oficiais de tarifas e da documentação técnica em
  11/12/2026 (fontes no fim do plano). Nenhum código mudou.
  - **PR-B (adiantado, não depende do provedor):** migration
    `20261218120000_external_payments` (`payment_provider_accounts` e `external_payments`,
    com RLS); porta `PaymentProvider` e adaptador falso (só fora de produção) em
    `src/modules/payments/gateway`; `ExternalPaymentsService` (configuração do provedor,
    cobrança que vence com a reserva, confirmação só pela consulta, divergências, recusa em
    `payment_failed`, liquidação por transferência); `TransfersService.record` dentro da
    transação do chamador; `OnlineOrdersService.chargeable`, `applyGatewayPayment` e
    `markPaymentFailed`. O registro manual (D17) não mudou. Sem rotas nem telas (PR-D).
- **Validação (PR-B):** `external-payments-tenant` (6 cenários: ciclo completo com tarifa
  estimada, liquidação única e consulta repetida sem efeito; tarifa real; divergências de
  valor, pedido já pago e pedido vencido; recusa e nova tentativa; provedor fora do ar e
  configuração inválida; isolamento e RLS) e teste unitário da tabela de tarifas.
  - **PR-A:** ADR-0024 com as condições da conta que a MAFA já usa (cartão em 1 dia útil, Pix
    na hora e sem taxa, taxas de 1x a 7x da tela do app). O proprietário mudou a D28 de 3x
    para 6x sem juros. A releitura da documentação do Checkout mostrou que não dá para
    limitar as parcelas (até 12x sempre aparece) e que o valor pago pode passar do cobrado.
    Só documentação.
  - **PR-C:** `InfinitePayProvider` (link e `payment_check`), rota pública
    `POST /payment-notifications/:provider/:companyId/:token`, inbox `payment_notifications` e
    migration `20261222120000_infinitepay_notifications`. Valor cobrado separado do pago; taxa
    zero para a loja acima de 6x; Pix liquidado na aprovação e cartão no aviso `settled`;
    estorno avisado só para conferência (`refundReview`). A configuração exige a taxa de cada
    parcela que a loja paga.
  - **PR-D:** rotas da equipe em `/payment-gateway` (configuração, pagamentos do pedido, a
    conferir, a liquidar, liquidação à mão e confirmação de estorno) e do canal
    (`POST /storefront/orders/:number/payment` e `/payment/check`, com contratos). Telas:
    pagamento online em Configurações, pagamentos e pendências em Pedidos e valor a receber no
    Financeiro. Correção: o reembolso de pagamento já liquidado sai da conta de destino, não da
    conta "a liquidar".
- **Validação (PR-D):** `infinitepay-tenant` com mais 4 cenários (configuração e permissão,
  canal e credenciais, liquidação à mão, reembolso e estorno) e telas conferidas no navegador
  com dados de teste. Nada foi testado contra a InfinitePay real.
- **Validação (PR-C):** `infinitepay-tenant` (servidor local que responde como a documentação):
  link, confirmação, repetição, 6x, 7x, divergências, estorno, token errado, segredos e
  isolamento. Nada foi testado contra a InfinitePay real.
- **Pendências / retomada:**
  - **PR-E:** o Pix real passou em 22/12/2026: link, confirmação pelo aviso, sem taxa e com o
    dinheiro na conta de destino. O estorno não gerou aviso registrado: a equipe confirma à mão.
    Cartão, liberação do dinheiro, 7x e link vencido **não foram testados**, por decisão do
    proprietário; conferir na primeira venda real
    ([roteiro](operations/validacao-infinitepay.md), seção 7);
  - correções do PR-E: aviso em formato desconhecido fica gravado (só os nomes dos campos), e o
    erro da InfinitePay diz o que conferir;
  - o site ainda não tem checkout: manter o pagamento online desligado até lá.

### Bloco 34 — Fase 3 da integração: preços, disponibilidade e pedidos

- **Período:** 2026-12-08 a 2026-12-11
- **Status:** concluído; plano aprovado pelo proprietário em 2026-12-08 ("Aprovo tudo"),
  PRs #39 a #46 publicados em produção pelo Release
- **Objetivo:** cumprir os critérios da Fase 3 em `docs/architecture/ecommerce-integration.md`,
  em oito PRs (A a H), com as decisões D11 a D22 (seção 6, "Plano da Fase 3").
- **Modificado:**
  - **PR-A:** ADR-0022 (pedido online ligado 1:1 a uma venda `site`, preço sempre do ERP,
    reserva por item com validade de 30 minutos, disponibilidade por estado com limite de 3
    por pedido, pedido misto num pedido só, número a partir de 1001, pagamento registrado
    pela equipe até o gateway, encomenda com prazo de 15 dias úteis) e o plano da fase.
    Nenhum código mudou.
  - **PR-B:** entrega (ADR-0011; D15, D20). Migration `20261210120000_delivery_settings`:
    `companies.delivery_min_days`, `delivery_max_days` e `logistics_cost_estimate` (R$ 15,00
    nas empresas existentes) e a tabela `delivery_areas` com RLS, já com as 7 cidades do ABC
    pelas faixas dos Correios. API `GET/PUT /delivery/settings` com auditoria
    `company.delivery_settings_updated`; canal `GET /storefront/delivery/check?cep=`, sem
    custo (contrato `storefrontDeliveryCheckResponseSchema`). No web: seção "Entrega" em
    Configurações › Empresa e "Margem no site" (preço do site − custo − custo logístico) no
    painel de variações e na prévia do diálogo de preço; a margem da loja não muda.
  - **PR-C:** promoções do site e preço de referência (ADR-0018, itens 2 e 3). Migration
    `20261211120000_product_promotions` (tabela `product_promotions` com RLS; cancelamento por
    `cancelled_at`). API `GET/POST /catalog/products/:id/promotions` e `POST .../:promotionId/cancel`
    com auditoria, recusa de sobreposição (trava da variação) e de início no passado. Funções
    puras em `promotions/channel-price.ts`: preço do site num instante, promoção ativa, preço de
    referência (menor preço dos 30 dias antes do início, só com 30 dias de histórico e só se
    maior que a promoção). O catálogo do canal sai com o preço final e os campos novos
    `referencePrice` e `promotionEndsAt`. No web, painel "Promoções no site" na página do
    produto. Canal fixo em `site`: promoção na loja não entra nesta fase.
  - **PR-D:** canal `site` na venda, preço do ERP, reserva com validade e disponibilidade por
    estado (ADR-0022, itens 2 a 5; D12, D13, D14). Migration
    `20261212120000_site_channel_reservations` (só adições): `SalesChannel.site`,
    `StockReservationStatus.expired`, `stock_reservations.expires_at`,
    `companies.site_reservation_minutes` (30) e `site_max_per_order` (3),
    `product_variants.accepts_backorder`. `SiteSalesService.place` cria a venda do site com o
    preço final do canal (divergente: `PRICE_CHANGED` com os preços atuais), limite por
    variação, reserva do disponível com validade e item por encomenda sem reserva (pedido misto
    numa venda só). Expiração preguiçosa em toda baixa e reserva; o saldo do ERP e o catálogo
    do canal contam a reserva vencida como livre. O catálogo do canal ganhou `availability`
    (`available`, `on_order`, `unavailable`) e `maxPerOrder`, nunca o saldo. No web:
    "Aceita encomenda no site" na edição da variação e seção "Pedido do site" nas
    configurações. A rota do pedido que chama `place` é do PR-F. Corrige também o fuso das
    datas do painel de promoções (PR-C), que quebrava a hidratação da página do produto.
  - **PR-E:** adiantamento do cliente, reembolso, obrigações e perdas na DRE (ADR-0021; ADR-0014).
    Migration `20261213120000_customer_advances`: tabelas `customer_advances` (saldo por venda) e
    `customer_advance_movements` (crédito, consumo, reembolso e reembolso após a venda), origens
    de caixa `customer_advance` e `customer_refund`. `CustomerAdvancesService`: o crédito entra
    no caixa líquido da tarifa e vira obrigação de entrega, e a reserva deixa de expirar; a
    confirmação consome o saldo sem nova entrada de caixa; cancelamento e devolução reembolsam.
    DRE: tarifa do pagamento antecipado no período da aprovação e linha "Perdas no
    fracionamento" (`fractioningLosses`) abaixo do CMV; o dashboard também desconta a perda e
    mostra `deliveryObligations`. Relatório `GET /reporting/obligations` por venda e por idade.
    No web: card "Pago a entregar" no início e nomes das origens novas no fluxo de caixa. A venda
    presencial não muda. Reembolso registrado já concluído (a equipe estorna no provedor e
    registra no ERP); as etapas "solicitado" e "falhou" do ADR-0014 ficam para o gateway.
  - **PR-F:** pedido online (ADR-0012; ADR-0022, itens 1, 6, 7, 9 e 10; D16, D17). Migration
    `20261214120000_online_orders` (só adições): tabelas `online_orders` (número por empresa a
    partir de 1001, referência do canal única, retrato do cliente e da entrega, datas de cada
    estado) e `online_order_status_changes` (histórico imutável com quem moveu), ambas com RLS;
    `companies.online_order_last_number`; `sale_items.fulfillment` (`reserved`/`on_order`).
    Canal: `POST /storefront/orders` (idempotência obrigatória, CEP da área atendida, CPF
    opcional validado), `GET /storefront/orders/:number` (só da própria credencial) e
    `POST .../cancel` (só não pago). Equipe: `GET/POST /orders...` para lista, detalhe,
    pagamento recebido (valor total, vira adiantamento), preparo, envio (confirma a venda;
    recusado com item por encomenda) e cancelamento com reembolso. Expiração preguiçosa do
    pedido não pago na leitura. As rotas de venda não movem a venda de um pedido
    (`SITE_SALE_LOCKED`). No web: tela Pedidos (menu Comercial), com filtro por estado,
    detalhe, histórico, registro de pagamento e cancelamento. Pagamento parcial fica para o
    gateway.
  - **PR-G:** encomenda (ADR-0005, itens 3 a 5; ADR-0022, itens 5, 7 e 8; D19). Migration
    `20261215120000_backorder_purchase_link` (só adição): `sale_items.purchase_item_id`. Com o
    pedido pago, a equipe liga o item por encomenda à compra aberta do mesmo produto (limitado
    ao que falta receber, descontado o já prometido a outros pedidos) ou reserva direto do
    estoque livre. O recebimento da compra reserva a mercadoria para os pedidos ligados, sem
    validade, do pagamento mais antigo ao mais novo; com tudo reservado, o pedido pode ser
    enviado. Prazo de 15 dias úteis a partir do pagamento destacado na lista de pedidos e no
    relatório de obrigações (`overdueBackorders`). No web: painel "Encomenda" no detalhe do
    pedido e aviso "Encomenda atrasada" na lista. Feriados não entram no prazo.
  - **PR-H:** eventos e job (ADR-0013; ADR-0023, novo; D21, D22). Migrations
    `20261216120000_outbox_events` (`outbox_events` com RLS, coalescência por `dedupe_key`,
    `integration_clients.webhook_url`/`webhook_secret`, função `enqueue_catalog_updated` e
    gatilho de saldo) e `20261216130000_promotion_notifications`. Eventos
    `order.status_changed` e `catalog.updated` (versão 1, contrato no pacote do site),
    gravados na mesma transação; despachante `GET /jobs/dispatch` pelo Vercel Cron a cada
    minuto (`apps/api/vercel.json`), protegido por `CRON_SECRET`, com assinatura HMAC-SHA256,
    10 tentativas em cerca de 24 horas, descarte sem destino, limpeza de pedidos e reservas
    vencidos e aviso de promoção agendada. Web: webhook por credencial e lista de eventos com
    reenvio na aba Integrações.
- **Motivo:** análise da Fase 3 feita em 2026-12-08 sobre a `main` (d661bb7): sem canal
  `site`, preço aceito do cliente da API (C4), reserva sem validade, sem adiantamento (C1,
  C7, C10), sem área atendida, promoções nem eventos.
- **Validação:** PR-A, revisão de texto. PR-B: `delivery-settings-tenant` (4 cenários:
  empresa nova sem área, gravação com auditoria e consulta do canal sem custo, recusas de
  faixa sobreposta/prazo invertido/custo inválido sem mudar nada, isolamento e permissão),
  teste unitário de `siteMargin` e conferência no navegador (faixas, erro de sobreposição,
  margem no site e prévia ao vivo no diálogo de preço). PR-C: `channel-price.spec` (6 casos),
  `promotions-tenant` (4 cenários: promoção ativa com preço "de" após 40 dias de histórico e
  volta ao normal ao cancelar; agendada com promoção anterior no cálculo; recusas e
  concorrência; isolamento e permissão), catálogo do canal ajustado e conferência no
  navegador (erro de início no passado, criação e cancelamento). PR-D: `site-sales-tenant`
  (6 cenários: estado e limite no canal sem saldo; preço divergente e limite recusados sem
  gravar; reserva de 30 minutos, vencida livre na consulta e liberada na nova reserva sem job,
  confirmação de reserva vencida recusada; última unidade disputada dá um pedido e uma recusa,
  encomenda e pedido misto; venda presencial sem validade; isolamento e permissão) e
  conferência no navegador. PR-E: `customer-advances-tenant` (5 cenários: exemplo da seção 4
  de ponta a ponta com tarifa no período da aprovação e receita e CMV só na confirmação;
  cancelamento com reembolso sem receita; reembolso parcial limitado ao pago e cancelamento de
  venda confirmada devolvendo o consumido; perda do fracionamento na DRE, mantida na
  reversão; isolamento e permissão) e teste unitário da DRE com a perda. PR-F: `online-orders-tenant`
  (6 cenários: ciclo completo com idempotência, número 1001, cliente achado por e-mail, venda
  travada nas rotas de venda, pagamento no valor total, preparo, envio e entrega sem nova
  entrada de caixa; recusas de CEP, preço e CPF sem gravar; expiração preguiçosa e
  cancelamento pelo canal liberando a reserva, pagamento vencido recusado; cancelamento pela
  equipe com reembolso e envio bloqueado com encomenda; concorrência de chave e de número;
  isolamento entre empresas e credenciais e permissão), teste unitário das ações da tela e
  conferência no navegador (pagamento, envio e entrega). PR-G: `backorders-tenant`
  (4 cenários: encomenda de ponta a ponta com recebimento parcial livre e completo reservado,
  envio com receita e CMV uma vez e sem nova entrada de caixa; ligação limitada ao que falta
  receber e reserva do estoque; prazo vencido nas obrigações e cancelamento com reembolso;
  isolamento) e teste unitário do prazo em dias úteis. PR-H: `events-outbox-tenant`
  (5 cenários: eventos de pedido e catálogo na transação, coalescidos, enviados assinados e
  conferidos, gatilho de saldo ao cruzar o zero; rollback sem evento; falha com espera, falho
  depois do limite, visível e reenviável com o mesmo id; rota do job fechada sem
  `CRON_SECRET` e com Bearer errado, cancelamento do pedido vencido com estoque liberado,
  aviso único de promoção agendada, descarte com credencial revogada; isolamento entre
  empresas, inclusive na RLS, validação do endereço, descarte ao remover o webhook e
  permissão do proprietário), testes unitários da assinatura e da política de novas
  tentativas, teste da tela e conferência no navegador (credencial, webhook com segredo
  mostrado uma vez, evento falho e reenvio).
- **Pendências / retomada:**
  - Fase 3 concluída com o PR-H. `CRON_SECRET` cadastrado e cron conferido pelo
    proprietário em Settings → Cron Jobs (a cada minuto);
  - conferir as faixas de CEP do ABC na tela de configurações (vêm dos Correios, sem
    validação por endereço);
  - webhook da credencial do site configurado quando o site receber eventos (Fase 5).

### Bloco 33 — Backup do Neon falhando no Release (HTTP 422)

- **Período:** 2026-12-08
- **Status:** concluído
- **Objetivo:** destravar o Release, que falhava na homologação desde o merge do #35.
- **Modificado:** `scripts/release/neon-backup.sh`; renumerado para 31 o bloco do ADR-0021,
  que tinha saído com o número 30, já usado pelo pipeline de release.
- **Motivo:** os Releases de 7e71e0e e 8670e4a pararam no passo "Backup no Neon" com HTTP
  422, e o script escondia a mensagem do Neon. A causa provável é o limite de branches do
  projeto: o script criava o backup novo antes de podar os antigos.
- **Correção:** a poda agora acontece antes da criação (ficam KEEP-1 do prefixo, e KEEP
  depois do novo); a falha mostra o código HTTP e a mensagem do Neon; só 423, 5xx e falha
  de rede repetem a tentativa.
- **Validação:** script testado contra uma API falsa do Neon com limite de 10 branches
  (poda um, cria o novo) e sem vaga (falha mostrando "HTTP 422: branches limit
  exceeded"). A confirmação real vem no próximo Release.
- **Pendências / retomada:** se ainda falhar, a mensagem do Neon no log diz a causa; os
  backups manuais (`backup-antes-*`) e o da carga do catálogo só saem à mão.

### Bloco 32 — Nota fiscal e custo logístico (decisões do proprietário)

- **Período:** 2026-12-08
- **Status:** concluído (documentação)
- **Objetivo:** registrar as duas informações que o plano esperava do proprietário.
- **Modificado:** `docs/architecture/ecommerce-integration.md` (mapa de ADRs, riscos,
  critério da Fase 6, seção 8 e próxima etapa). Nenhum ADR existente foi editado e nenhum
  código mudou.
- **Decisões do proprietário (2026-12-08):**
  - **nota fiscal:** por enquanto não será emitida; o pedido online usa o recibo do ERP,
    como a venda presencial (ADR-0010 continua adiado);
  - **custo logístico:** R$ 10,00 a R$ 15,00 por pedido (hoje a maioria das entregas é
    presencial; a MAFA vai adotar uma embalagem de presente). O valor inicial da
    configuração é R$ 15,00, o teto da faixa, para não superestimar a margem.
- **Validação:** revisão de texto.
- **Pendências / retomada:**
  - o custo estimado vira configuração da empresa na frente C3 e é revisto pelas despesas
    reais lançadas em `frete` e `transporte`;
  - risco fiscal: se o enquadramento da MAFA exigir nota em venda ao consumidor, rever a
    decisão antes do piloto.

### Bloco 31 — Regras contábeis gerenciais (ADR-0021)

- **Período:** 2026-12-08
- **Status:** concluído (documentação)
- **Objetivo:** tirar da dependência de um contador as decisões que bloqueavam o núcleo
  financeiro da Fase 3 (N3).
- **Modificado:** novo `docs/architecture/decisions/0021-regras-contabeis-gerenciais.md`;
  `docs/architecture/ecommerce-integration.md` (mapa de ADRs, seção 4, P0, N3, critérios das
  Fases 3 e 6, D5, seção 8 e encerramento da Fase 2). Nenhum ADR existente foi editado e
  nenhum código mudou.
- **Motivo:** a MAFA não tem contador; o proprietário pediu, em 2026-12-08, que as regras
  fossem decididas como regras gerenciais do ERP (a DRE é gerencial, RN 11.7).
- **Decisões:** receita em `shipped`; adiantamento no caixa e como obrigação de entrega, fora
  da receita e da DRE; tarifa do provedor no período da aprovação; perda do fracionamento
  como custo da operação, com a linha "Perdas no fracionamento" na DRE.
- **Validação:** revisão de texto; os critérios de validação do ADR-0021 viram testes na
  Fase 3.
- **Pendências / retomada:**
  - obrigação de nota fiscal nas vendas online, conforme o enquadramento da MAFA (ADR-0010);
  - custo logístico estimado por pedido (C3), a informar pelo proprietário;
  - implementar a linha de perdas na DRE junto com o núcleo financeiro da Fase 3.

### Bloco 30 — Pipeline de release automatizado (ADR-0020)

- **Período:** 2026-12-07
- **Status:** implementado; falta a configuração única do proprietário (runbook)
- **Objetivo:** o proprietário só revisa e aprova. Migrations, backup, seed e publicação ficam
  com o GitHub Actions, na ordem migration primeiro, código depois.
- **Modificado:**
  - `.github/workflows/release.yml`:
    - homologação automática depois do CI verde na `main`;
    - produção com aprovação no environment `producao`.
  - `.github/workflows/migrations.yml`: recusa migration não aditiva sem o rótulo
    `migration-destrutiva`.
  - `scripts/release/`:
    - `check-database.sql` (ambiente do banco e donos das tabelas);
    - `neon-backup.sh` (backup e poda);
    - `wait-vercel.sh`;
    - `check-diagnostico.sh`;
    - `check-migrations.sh`.
  - Branch `producao` criada. Ela passa a ser a branch de produção dos projetos no Vercel.
  - ADR-0020 e runbook ("Release automatizado"), com o caminho manual mantido para
    emergências.
- **Motivo:** a ordem manual (migration antes do merge) era frágil. O PR-B da Fase 2 ficou
  parado porque o merge publicaria código antes da migration.
- **Validação:** scripts testados localmente:
  - conferência do banco: produção, homologação, ambiente inválido e papel sem posse;
  - backup contra uma API do Neon simulada, com nova tentativa e poda;
  - espera dos deploys e diagnóstico contra o GitHub e o site reais;
  - checagem de migrations: histórico inteiro sem falso positivo, e um caso destrutivo
    sintético recusado.
- **Pendências / retomada:**
  - configuração única do proprietário (runbook, "Configuração única");
  - primeira execução do Release depois do merge;
  - depois, o #29 (PR-B da Fase 2) passa pelo fluxo.

### Bloco 29 — Fase 2 da integração: catálogo e inteligência olfativa

- **Período:** 2026-12-07
- **Status:** concluído; revisão e merge de cada PR autorizados pelo proprietário em
  2026-12-07, e cada um publicado pelo Release (homologação, depois produção com aprovação)
- **Objetivo:** cumprir os critérios da Fase 2 em `docs/architecture/ecommerce-integration.md`,
  em seis PRs (A a F), conforme o plano aprovado pelo proprietário em 2026-12-07 (decisões
  D1 a D10, na seção 6 do mesmo arquivo).
- **Modificado:**
  - **PR-A:** ADR-0018 (preço por canal com herança; promoções, preço de referência de 30
    dias e Momentos para a Fase 3) e ADR-0019 (conteúdo editorial, gênero, tipos de
    variação, listas da curadoria, carga inicial e referências a marcas). Nenhum código
    mudou.
  - **PR-B:** variações gerenciáveis (tipo `frasco|decant|splash|spray|locao`, volume em ml,
    situação ativa/inativa), custo médio e preço por variação, e preço próprio do site
    (`product_prices.channel`; nulo = loja). Migration
    `20261207120000_variants_and_price_channel` liga os preços antigos à única variação do
    produto. API `catalog/products/:id/variants`, reprecificação por variação e canal, e
    venda, compra, kit, estoque e relatórios usando o custo da variação. No web: painel
    "Variações" na página do produto e uma linha por variação em venda, compra, kit,
    consulta e estoque.
  - **PR-C:** conteúdo comercial e publicação no site. Produto ganha slug, descrição curta
    e longa, gênero, nome em árabe e linha da fragrância (`fragrance_lines`); fotos
    múltiplas com papel (frasco, ambiente claro, ambiente escuro) e ordem
    (`product_images`, a primeira continua em `products.image_url`); publicação por canal
    (`product_channel_listings`, com vitrine) e visibilidade por variação
    (`variant_channel_listings`). Migration `20261207150000_product_content_images_listings`
    (aditiva; copia a foto existente). A API recusa publicar sem os requisitos e recusa
    mudanças que quebrariam um produto publicado. No web: painel "Site" (conteúdo,
    publicar, vitrine, variações no site) e galeria de fotos na página do produto.
  - **PR-D:** ficha olfativa e curadoria. Listas da curadoria numa tabela só
    (`olfactory_terms`: famílias, sensações, contextos, eixos do DNA, acordes e notas),
    copiadas do protótipo para cada empresa na primeira vez. Ficha por produto
    (`olfactory_profiles`, `olfactory_profile_items`, `olfactory_references`) com o
    conteúdo editorial do ADR-0019. Salvar sempre devolve a ficha para revisão; aprovar
    exige a ficha completa e a nova permissão `approve_olfactory_profile`, só do
    proprietário. Migration `20261208120000_olfactory_profiles` (aditiva). No web: painel
    "Ficha olfativa" na página do produto, tela de edição da ficha e tela das listas da
    curadoria.
  - **PR-E:** fracionamento de decants (ADR-0006, decisão D5). Abrir um frasco tira 1
    unidade do estoque (origem `fractioning`) e cria um frasco aberto (`open_bottles`) com
    o custo médio da hora e o volume em ml. Cada fracionamento (`fractionings`) gera
    decants do mesmo produto com custo proporcional ao volume, mais embalagens cadastradas
    (outros produtos de estoque, 1 por decant), e registra a perda em ml com motivo e
    custo (`loss_cost`). "Voltar ao frasco" desfaz até a quantidade gerada, só com os
    decants ainda em estoque, e devolve as embalagens. Baixa do volume atômica; frasco
    esgota em 0 ml. Migration `20261208150000_fractioning` (aditiva). No web: painel
    "Fracionamento" na página do produto e rótulo "Fracionamento" nas movimentações.
    Decisões: a perda fica registrada na operação e ainda não entra na DRE (depende do
    contador); o volume restante do frasco aberto fica fora do saldo de estoque; não há
    operação para devolver um frasco aberto ao estoque.
  - **PR-F:** rotas de catálogo do canal e carga dos 39 produtos do protótipo.
    `GET /storefront/catalog/products` e `/:slug` (escopo `catalog:read`): só produto
    publicado, preço do site com herança da loja, ficha olfativa só aprovada e referências
    a marcas de terceiros só com a nova liberação `companies.publish_olfactory_references`
    (migration `20261209120000_channel_reference_release`, desligada; muda em
    Configurações → Integrações, só o proprietário, com auditoria). Contratos `strict` em
    `@erp-mafa/storefront-contracts`; sem saldo de estoque (D10). Carga:
    `PrototypeCatalogLoader` (mesmos serviços da API), retrato
    `prisma/data/prototype-catalog.json`, script `scripts/catalog/load-prototype-catalog.ts`
    (recusa banco sem a marca de homologação) e workflow manual "Carga do catálogo
    (homologação)", com backup no Neon. Runbook, seção 3.3.
- **Motivo:** pré-requisitos da Fase 2 (ADR-0009, pontos pendentes) e plano aprovado.
- **Validação:** PR-A só de documentação. PR-B: integração da API (inclui 6 cenários novos de
  variação, custo e canal, com isolamento entre empresas), `pnpm test:tenant`, testes, tsc e
  lint do web; telas conferidas no navegador local. PR-C: 5 cenários novos de integração
  (fotos, compatibilidade com `image_url`, conteúdo e linhas, requisitos de publicação,
  isolamento entre empresas), 179 testes de integração, testes do web, tsc e lint; telas
  conferidas no navegador local. PR-D: 6 cenários novos de integração (listas,
  ficha completa e aprovação, ficha incompleta, referência sem tipo e termo inválido,
  permissão de aprovar, isolamento entre empresas), 185 testes de integração, testes do
  web, tsc e lint; telas conferidas no navegador local. PR-E: 5 cenários novos de
  integração (exemplo do ADR-0006 com 100 ml, 10 decants e 5 ml de perda; reversão
  recusada para decant vendido; volume, origem e destino inválidos e frasco esgotado;
  embalagem no custo e no estoque; permissões e isolamento entre empresas), 190 testes de
  integração, 53 unitários, 125 do web, tsc e lint; abrir, fracionar e voltar ao frasco
  conferidos no navegador local. PR-F: 5 cenários novos de integração (catálogo do canal:
  só o publicado, preço do site, variação tirada do site, teste de vazamento em todas as
  respostas do canal; ficha só aprovada e referências só com a liberação; isolamento,
  escopo e tipo de token; carga: retrato com 39 produtos, enriquecimento sem mexer em
  preço, custo e estoque, criação inativa e segunda execução sem duplicar), 195 testes de
  integração, 53 unitários, 125 do web, tsc e lint; script testado no banco local com o
  papel de dono (FORCE RLS devolvido nas 53 tabelas) e com o papel da aplicação; liberação
  conferida no navegador local.
- **Carga em homologação:** rodada em 2026-12-07 pelo workflow manual, na MAFA Store, com
  backup `backup-carga-catalogo-20261207-202153-b01791e`: 39 produtos criados inativos, 32
  decants e 39 fichas em revisão, em cerca de 13 minutos (uns 20 s por produto, pelo
  `FORCE RLS` desligado e religado em 53 tabelas a cada transação). Nenhum SKU do protótipo
  coincidiu com os da MAFA, então nenhum produto existente foi enriquecido.
- **Pendências / retomada:**
  - antes de uma carga em produção, casar os SKUs do protótipo com os da MAFA (hoje a
    homologação tem alguns produtos duas vezes: o real, ativo, e o do protótipo, inativo);
  - fotos dos 39 produtos e revisão das fichas pela curadoria antes de publicar;
  - o workflow da carga usa a mesma fila do Release: enquanto um Release espera a aprovação
    da produção, a carga fica na fila (aconteceu em 2026-12-07);
  - lançar o custo da perda do fracionamento na DRE, quando o contador definir a conta;
  - ligar a liberação das referências (Configurações → Integrações) só depois da
    validação jurídica (ADR-0019, pontos pendentes).

### Bloco 28 — Fase 1 da integração: fundação do e-commerce e integridade do ERP

- **Período:** 2026-12-01 a 2026-12-07
- **Status:** concluído; revisão e merge autorizados pelo proprietário em 2026-12-06
- **Objetivo:** cumprir os critérios da Fase 1 em `docs/architecture/ecommerce-integration.md`,
  em cinco PRs (A a E), conforme o plano aprovado pelo proprietário (decisões D1 a D9).
- **Modificado:**
  - **PR-A:** `scripts/homolog/anonymize.sql`, `verify.sql`, `hash-password.mjs` e a seção
    "Homologação" do runbook. Nenhum código da aplicação mudou.
  - **PR-B (N1 e N2):**
    - `InventoryService.decrementAvailable`: baixa condicional e atômica do disponível
      (`UPDATE ... WHERE quantity_available >= quantidade`) em venda, reserva, ajuste e
      estorno de compra;
    - `SalesService.lockSale`: `SELECT ... FOR UPDATE` da venda em reservar, confirmar,
      cancelar e devolver;
    - `sales.confirmed_at`, gravada na confirmação, com backfill pela auditoria (D1);
    - relatórios, DRE, resumo e tendência por data de confirmação;
    - migration `20261201120100_stock_balance_guard`: CHECKs `NOT VALID` em reservado e
      em trânsito, e trigger que recusa saldo disponível negativo quando a empresa não
      permite (D2);
    - `docs/data/data-dictionary.md` atualizado.
  - **PR-C (segurança e observabilidade):**
    - `RequestContextMiddleware`:
      - id de correlação (`X-Request-Id` recebido ou gerado);
      - cabeçalhos de segurança, sem `helmet` e sem `X-Powered-By`;
      - uma linha de log JSON por requisição, sem corpo, token nem dado pessoal;
    - `JsonLogger` no Vercel, e o filtro de erros registra o id;
    - limite de requisições no Postgres (`rate_limit_buckets`, migration
      `20261201130000_rate_limit_buckets`), aplicado ao login e ao refresh, com 429 e
      `Retry-After`;
    - o web do ERP repassa o id e, quando configurado, o cabeçalho de bypass do Vercel
      (`API_PROTECTION_BYPASS_SECRET`);
    - runbook (seção 3.1) e dicionário de dados atualizados.
    - **Ajuste de D4:** o limite de 10/min do login é por conta (e-mail com hash), e não
      por IP. O web chama a API de servidor para servidor, então um limite por IP
      bloquearia a loja inteira. O limite por IP fica em 100/min. Valores configuráveis.
      **Aprovado pelo proprietário em 2026-12-04.**
  - **PR-D (porta de canal, ADR-0008):**
    - `integration_clients` (migration `20261201140000_integration_clients`), sem RLS pela
      decisão D3;
    - credencial `mfs_<prefixo>_<segredo>`, com o segredo em argon2id e mostrado só uma vez;
    - gestão em `/integrations/clients` com `manage_integrations` (só o proprietário, D9) e
      auditoria;
    - `IntegrationAuthGuard`:
      - lê a credencial do banco a cada requisição;
      - roda o argon2 uma vez por instância;
      - aplica o limite por credencial;
      - exige o escopo da rota (`@RequireScope`);
      - exige `Idempotency-Key` onde há `@RequireIdempotency`;
      - preenche `request.user` para a transação com RLS;
    - `JwtAuthGuard` recusa credencial de canal;
    - `GET /storefront/ping`;
    - pacote `packages/storefront-contracts`;
    - aba "Integrações" em Configurações, oculta sem a permissão;
    - runbook (seção 3.2) e dicionário de dados atualizados.
  - **PR-E (`apps/storefront`, ADR-0015):**
    - Next.js 16.3 e React 19.2, com TypeScript, ESLint e Vitest;
    - página "em construção" com `noindex`;
    - `GET /api/diagnostico`, só no servidor: ping na API de canal e `SELECT 1` no banco do
      site, devolvendo só estados;
    - Prisma com banco próprio, só com a tabela técnica `schema_info`. Usa o gerador
      `prisma-client` com saída própria: o padrão sobrescreveria o cliente da API, porque
      o pnpm compartilha o `@prisma/client`, e arrastaria o projeto inteiro para a função
      no build;
    - `AGENTS.md` do site;
    - regra `no-restricted-imports` contra `apps/api`, `apps/web`, `packages/ui` e outros
      pacotes do ERP;
    - protótipo V18 (`src/`) em `prototype/`, fora do build;
    - job "Storefront" no CI, com checagem da credencial no bundle do navegador;
    - runbook "Site (apps/storefront)" com banco, projeto Vercel e diagnóstico.
- **Motivo:** ADR-0016 (homologação sem dados pessoais reais) e critérios 1 a 10 da Fase 1.
- **Validação:**
  - **PR-A:** testado numa cópia descartável do banco local:
    - recusa sem a marca de homologação;
    - anonimiza com a marca;
    - o verificador zera todas as pendências;
    - a segunda execução é idempotente;
    - funciona com papel dono sem superusuário e sem `BYPASSRLS` (cenário do Neon), com o
      `FORCE ROW LEVEL SECURITY` restaurado no fim.
  - **PR-B:**
    - `tsc` sem erros e lint sem erros (avisos inalterados);
    - 53 testes unitários e 147 de integração passando;
    - nova suíte `stock-concurrency-confirmation`, com seis cenários: última unidade
      disputada na venda e na reserva, a mesma venda confirmada duas vezes, empresa com
      estoque negativo permitido, `UPDATE` direto recusado pelo banco e venda criada
      ontem e confirmada hoje;
    - migrations aplicadas no banco local, com as 8 vendas confirmadas preenchidas.
  - **PR-C:**
    - `tsc` sem erros e lint sem erros, na API e no web;
    - 53 testes unitários e 156 de integração da API passando;
    - 114 testes do web passando;
    - nova suíte `observability-rate-limit`, com nove cenários: id gerado, repassado e
      saneado; cabeçalhos; log sem senha, e-mail nem token; 429 somando duas instâncias da
      API; uma conta não afeta outra; tentativas simultâneas não passam do limite; refresh
      limitado.
  - **PR-D:**
    - `tsc`, lint e build sem erros;
    - API: 53 testes unitários e 168 de integração;
    - web: 116 testes;
    - nova suíte `channel-gateway-tenant`, com 12 cenários:
      - isolamento entre empresas na gestão e no ping;
      - só o proprietário gerencia;
      - 401 cruzado entre token de usuário e credencial;
      - 403 sem escopo;
      - revogação na requisição seguinte;
      - último uso;
      - 429 por credencial;
      - segredo fora do log e da auditoria;
      - 400 sem `Idempotency-Key`;
      - duas requisições simultâneas com um efeito e a mesma resposta;
    - tela conferida no navegador (criar, ver o segredo uma vez, listar e revogar) com uma
      empresa de teste no banco local.
  - **PR-E:**
    - `tsc`, lint e build do site sem avisos;
    - 15 testes do site:
      - diagnóstico com a API simulada (credencial e bypass enviados, resposta só com
        estados, contrato violado vira erro);
      - fronteira servidor/navegador;
      - regra de importação recusando seis importações proibidas e aceitando os contratos;
    - `check:bundle` sem a credencial no bundle do navegador;
    - de ponta a ponta no ambiente local: `/api/diagnostico` com credencial real do ERP local
      e banco `mafa_storefront` devolveu `erp: ok` e `banco: ok`.
  - **Ambientes (2026-12-06 e 07):**
    - homologação montada pelo proprietário (branch `homologacao` no Neon, anonimizada, e
      deploys de prévia da API e do web no branch Git `homologacao`), com login conferido;
    - migrations e seed da Fase 1 aplicados em produção **antes** do merge;
    - PRs #19 a #24 mergeados; como eram empilhados, o #25 levou o código à `main`;
    - em produção, login inválido responde 401 `INVALID_CREDENTIALS`, com `X-Request-Id` e
      cabeçalhos de segurança;
    - `/api/diagnostico` do site com `erp: ok` e `banco: ok` em homologação e em produção.
- **Correções feitas na validação:**
  - `96e4bd3`, scripts de homologação:
    - a marca passou a ser o comentário do banco, porque o Neon recusa
      `ALTER DATABASE ... SET app.environment` para quem não é superusuário;
    - o `psql` roda pelo container `app`, porque o Alpine do container `postgres` não
      resolve os endereços do Neon;
    - checagem de dono das tabelas antes de alterar dados.
  - PR #26, site:
    - Prisma sem motor nativo (`engineType = "client"` com `@prisma/adapter-pg`), porque o
      Vercel não levava o binário para a função;
    - o diagnóstico registra o motivo da falha no log do servidor, sem segredos.
  - runbook atualizado com o que apareceu na montagem dos ambientes.
- **Pendências / retomada:**
  - o proprietário faz o reset da senha do papel dono do banco de produção no Neon, que
    apareceu num terminal durante a validação, e atualiza as `DIRECT_URL`;
  - conferir os donos das tabelas no Neon: na homologação, uma tabela tinha dono diferente
    do papel da `DIRECT_URL`, e isso pode atrapalhar migrations futuras;
  - próxima etapa: análise da Fase 2 (`docs/architecture/ecommerce-integration.md`, seção 9).

### Bloco 27 — Fase 0 da integração: validação final dos ADRs e do planejamento

- **Período:** 2026-12-01 a 2026-12-01
- **Status:** concluído, aprovado pelo proprietário em 2026-12-01
- **Objetivo:** validar os ADR-0005 a 0014 e o planejamento antes da execução, fechar
  contradições e lacunas de arquitetura e definir os critérios de aceite das Fases 1 a 6.
- **Modificado:**
  - ADR-0005, 0007, 0008, 0009, 0012 e 0013 revisados (K1 a K5), com aprovação explícita
    do proprietário, conforme o `AGENTS.md`;
  - novos ADR-0015 (e-commerce em `apps/storefront`), ADR-0016 (ambientes, migrations e
    observabilidade) e ADR-0017 (conta do consumidor e LGPD);
  - `docs/architecture/ecommerce-integration.md` com o ciclo de desenvolvimento, as fases e
    os critérios de aceite.

  A pasta não rastreada `mafa-prototipo/`, copiada para a raiz pelo app da sessão, foi
  movida para fora do repositório. Nenhum código, schema, migration, configuração ou
  dependência foi alterado.
- **Motivo:** fase 0 do plano de execução aprovado pelo proprietário (ciclo fixo de seis
  etapas, sem iniciar uma fase antes dos critérios da anterior).
- **Validação:**
  - conferência de consistência entre ADRs, planejamento e código (`52972b6`);
  - deploy da API conferido pelos deploys registrados no GitHub (projetos Vercel
    `erp-mafa-api` e `erp-mafa-web`, prévia por branch, Deployment Protection ativo);
  - domínio de produção da API (`erp-mafa-api.vercel.app`) respondendo 401 em JSON sem
    login do Vercel, com a borda em `gru1` e a função executando em `iad1`.

  Nenhum teste executado, porque não houve alteração funcional.
- **Pendências / retomada:**
  - o proprietário confirmou a conta Vercel Pro e o domínio da API, e cria a branch de
    homologação no Neon pelo passo a passo;
  - próximo passo: a análise da Fase 1, incluindo a região da função da API (`iad1`) em
    relação ao banco.

### Bloco 26 — ADRs e planejamento da integração com o e-commerce

- **Período:** 2026-12-01 a 2026-12-01
- **Status:** concluído (somente documentação)
- **Objetivo:** registrar as dez decisões da integração ERP × e-commerce, conferir a
  compatibilidade com o código atual e preparar o plano de execução, sem implementar.
- **Modificado:** `docs/architecture/decisions/0005` a `0014` (novos ADRs);
  `docs/architecture/ecommerce-integration.md` (novo planejamento). Nenhum código, schema,
  migration, configuração ou dependência foi alterado.
- **Motivo:** auditoria do ERP para a integração com o e-commerce e decisões consolidadas
  pelo proprietário (encomendas, decants, gateway, API de canal, catálogo olfativo, nota
  fiscal, entrega, pedidos online, eventos, reembolsos).
- **Validação:** conferência manual do código na base `52972b6`; nenhum teste executado,
  porque não houve alteração funcional.
- **Pendências / retomada:**
  - nenhuma implementação começa sem aprovação do proprietário;
  - próxima etapa recomendada: S1 (credencial e rotas de canal) e N1 + N2 (trava de
    estoque, data de confirmação da venda, validação de preço), conforme a seção 9 do
    planejamento;
  - informações externas pendentes na seção 8 (contador, provedores de pagamento,
    curadoria, jurídico).

### Bloco 25 — Operações avançadas essenciais do MVP

- **Período:** 2026-08-06
- **Status:** concluído.
- **Objetivo:** eliminar os últimos controles paralelos indispensáveis ao uso
  diário: parcelamentos automáticos, devoluções/estornos, inventário físico e
  distribuição gerencial do lucro.
- **Modificado:** vendas agora aceitam entrada imediata opcional e agenda de até
  60 parcelas, exigem cliente no crédito e geram `receivables` cuja soma em
  centavos é exatamente o saldo. Compras recebidas e despesas futuras também
  geram agendas mensais em `payables`; os detalhes Web mostram essas parcelas.
  Devoluções de venda ajustam primeiro os recebíveis ainda abertos e lançam
  saída de caixa para o valor já realizado. Compras recebidas ganharam estorno
  explícito com motivo: ele bloqueia quando já há pagamento, reverte estoque e
  custo médio, cancela parcelas pendentes e mantém todo o histórico. A tela de
  Estoque ganhou inventário físico completo — foto esperada, salvamento da
  contagem e conclusão que cria movimentos/ajustes apenas para divergências.
  Configurações ganhou política de distribuição do lucro por vigência; a DRE
  aplica reinvestimento, pró-labore, reserva e marketing somente sobre resultado
  líquido positivo, sem classificá-los como despesa, e o Dashboard exibe essa
  projeção com acesso direto à política. A política de estoque
  negativo do Bloco 24 passou a ser respeitada nas saídas e ajustes.
- **Dados e segurança:** migrations
  `20260806193758_add_operation_installments`,
  `20260806194442_add_physical_inventory`,
  `20260806195211_add_expense_installments`,
  `20260806195544_add_profit_distribution_policies`,
  `20260806195928_add_sale_return_cash_origin` e
  `20260806200500_enable_rls_new_tables` foram criadas e aplicadas. As tabelas
  novas usam RLS forçada com `app.current_company_id`; todos os comandos usam o
  tenant autenticado, permissões no backend e auditoria para conclusão/estorno
  e mudança de política. Dicionário de dados, OpenAPI e README foram atualizados.
- **Motivo:** BR §§10.6, 10.8, 10.11, 10.14, 10.15 e RN-SALE-027,
  RN-REC-010, RN-DRE-002/003/004 exigem que parcelas nasçam da operação, estoque
  seja reconciliável por inventário, correções sejam movimentos auditáveis e a
  distribuição aconteça somente depois do lucro líquido.
- **Validação:** `pnpm test` passou com 13 suítes/46 testes; build da API,
  TypeScript e ESLint do Web passaram; integração completa passou com 15
  suítes/96 testes; `pnpm test:tenant` passou com 5 suítes/14 testes;
  `git diff --check` passou. A cobertura integrada inclui venda e despesa em
  três parcelas, compra parcelada seguida de estorno, inventário com divergência
  e política temporal aplicada à DRE. O build Web continuou em Turbopack e
  encontrou o bloqueio ambiental já conhecido ao criar processo/porta
  (`Operation not permitted`), sem erro de TypeScript ou lint.
- **Pendências / retomada:** validar visualmente os novos fluxos no navegador e
  executar o build Web num ambiente que permita o processo auxiliar do
  Turbopack. Pagamento imediato de compra continua sendo registrado pelo fluxo
  normal de conta a pagar; não foi criado um segundo mecanismo de caixa.

### Bloco 24 — Catálogo, empresa e equipe em Configurações

- **Período:** 2026-08-06
- **Status:** concluído.
- **Objetivo:** fechar os cadastros e configurações-base que ainda impediam a
  administração autônoma da empresa: categorias, marcas, dados operacionais e
  acessos da equipe.
- **Modificado:** Categorias e Marcas ganharam edição, inativação e reativação
  auditadas, sempre escopadas à empresa e sem exclusão física. Foi criada a área
  Web `Configurações`, com abas responsivas de Catálogo, Empresa e Equipe. A
  empresa agora armazena contato, moeda, fuso, início da operação, cor de marca,
  política de estoque negativo, rateio padrão, estoque mínimo padrão e limite de
  desconto. A moeda fica bloqueada após existirem operações. A equipe ganhou
  listagem de membros, convite por link válido por sete dias, aceite público por
  token, atribuição de perfil e remoção lógica; o último proprietário e o próprio
  acesso não podem ser removidos. Mudanças de perfil revogam refresh tokens.
  Criada e aplicada a migration `20260806192214_add_company_settings`; a seed
  adicionou `view_company_settings`, `manage_company_settings` e `manage_users`.
- **Motivo:** BR §§7.2, 9, 10.1, 10.2, 10.4 e 10.22 exigem categorias
  estruturadas, configuração independente e administração segura de usuários.
  A implementação preserva DS-PERM-001 e usa os contratos dos módulos Catalog,
  Identity e Tenancy, sem confiar em `company_id` do cliente.
- **Validação:** migration aplicada no banco local; seed local executada; build
  da API, ESLint e TypeScript do Web passaram. A integração completa passou com
  15 suítes/91 testes, incluindo edição auditada de categoria/marca,
  isolamento das configurações, convite/aceite/login e bloqueio de acesso à
  administração para Vendedor.
- **Pendências / retomada:** avançar para o Bloco 25. O envio automático do link
  por e-mail depende do provedor de notificações; no MVP o link é copiado pela
  pessoa administradora. Configurações que ainda não têm comportamento de
  domínio não foram expostas como controles decorativos.
- **Ajuste pós-validação:** corrigido o formulário de convite da equipe para
  preservar a referência do elemento antes da chamada assíncrona. O reset agora
  acontece sobre essa referência estável e, ao adicionar um usuário já
  existente, antes do recarregamento da lista; isso elimina o erro
  `event.currentTarget.reset` sem alterar o convite criado no backend.

### Bloco 23 — Dashboard operacional por perfil

- **Período:** 2026-08-06
- **Status:** concluído — aguardando validação visual e funcional do usuário.
- **Objetivo:** transformar Início em uma visão rápida e acionável do negócio,
  com período reproduzível, comparação equivalente, navegação até as origens e
  conteúdo realmente adaptado às permissões de cada papel.
- **Período e indicadores:** a tela aceita mês atual, últimos 30 dias, mês
  anterior ou intervalo personalizado; mostra datas exatas e informa que a
  comparação utiliza o período anterior equivalente. KPIs de faturamento,
  lucro estimado, saldo de caixa, ticket médio, estoque baixo e produtos ativos
  são compostos conforme o perfil, identificam competência/caixa/posição atual e
  levam à listagem que forma o número. Variações percentuais usam texto e seta,
  nunca somente cor.
- **Alertas e análise:** uma faixa acionável reúne estoque baixo, recebimentos
  vencidos e pagamentos vencidos. A evolução diária de vendas usa apenas a cor
  de acento, possui tooltip nativo e uma tabela acessível equivalente. Produtos
  mais vendidos consideram quantidade líquida após devoluções. Resumos de
  estoque, compromissos financeiros e resultado gerencial aparecem somente
  quando o usuário possui os dados necessários.
- **Responsividade e estados:** cards reorganizam de quatro colunas até uma; o
  filtro de período, alertas, gráfico e listas se adaptam ao mobile. Períodos sem
  vendas mostram estado vazio orientativo. A interface reutiliza tokens e ícones
  do sistema e mantém links claros para Vendas, Estoque, Produtos e Financeiro.
- **Segurança por perfil:** criada a permissão `view_dashboard` para Owner,
  Admin, Vendedor, Estoquista, Financeiro e Visualizador. Ela libera somente o
  endpoint do dashboard; DRE e demais relatórios continuam exigindo
  `view_reports`. O backend agora omite métricas de vendas, estoque, despesas,
  recebíveis, pagáveis, caixa, custo e lucro individualmente conforme as
  permissões do JWT. Assim, Vendedor recebe vendas/ticket/tendência sem caixa,
  despesas, valor de estoque, CMV ou lucro; Estoquista recebe apenas contexto de
  catálogo/estoque; dados sensíveis nunca dependem apenas de ocultação no Web.
- **Backend e contrato:** `GET /reporting/dashboard` passou a usar
  `view_dashboard` e ganhou série diária de vendas, cinco produtos mais vendidos
  e contadores de títulos vencidos. O lucro por produto é omitido sem
  `view_profit`. Seed e OpenAPI foram atualizados; não houve migration porque as
  permissões continuam armazenadas no array das roles existentes.
- **Modificado:** `apps/web/src/app/(app)/inicio/page.tsx`, estilos globais,
  controller/service/testes de Reporting, seed de roles,
  `docs/api/openapi.yaml` e este registro.
- **Validação:** TypeScript e ESLint do Web, build e 12 suítes/44 testes unitários
  da API e `git diff --check` passaram. A integração de Reporting passou com 1
  suíte/7 testes, incluindo o payload restrito de Vendedor; `pnpm test:tenant`
  passou com 5 suítes/14 testes. A seed foi executada no banco local e atualizou
  as roles com `view_dashboard`.
- **Pendências / retomada:** validar visualmente os quatro períodos, gráfico,
  alertas e visões de Owner/Vendedor/Estoquista. Sessões emitidas antes da seed
  podem precisar de novo login para que o JWT carregue `view_dashboard`.
  Relatórios completos/exportação continuam uma etapa separada; o Dashboard usa
  apenas análises já sustentadas pelos dados atuais.

### Bloco 22 — Padronização funcional e visual da tela de Financeiro

- **Período:** 2026-08-06
- **Status:** concluído — aguardando validação visual e funcional do usuário.
- **Objetivo:** substituir a página fragmentada de formulários e listas curtas
  por uma central financeira responsiva que diferencie claramente caixa
  realizado, valores previstos e configuração, preservando permissões e
  rastreabilidade.
- **Navegação e visão geral:** Financeiro foi dividido nas abas Visão geral, A
  receber, A pagar, Despesas, Fluxo de caixa e Configurações; cada aba só aparece
  quando o perfil possui a permissão correspondente. A visão geral apresenta
  saldo realizado das contas, valores previstos a receber/pagar e quantidade de
  títulos vencidos, sempre identificando regime de caixa ou previsto. Os cards
  são links para os históricos que compõem cada número. Somas de dinheiro no
  Server Component usam centavos inteiros, sem aritmética binária de ponto
  flutuante.
- **Contas a receber e pagar:** as listas passaram a exibir todo o histórico —
  pendentes, parciais, realizadas, vencidas e canceladas — com busca, filtro,
  paginação de 10 itens e estado vazio dentro do grid. O menu de três pontos
  oferece ficha detalhada, baixa total/parcial e cancelamento somente para quem
  possui permissão. A ficha mostra valor original, realizado, saldo, parte
  relacionada e pagamentos imutáveis; baixa usa modal curto, máscara BRL,
  juros/desconto e chave idempotente. Cancelamento exige motivo e permanece no
  histórico.
- **Despesas:** a listagem agora possui busca, filtro de status, identificação de
  competência/categoria/origem, detalhe e cancelamento contextual de despesas
  pendentes. O cadastro foi transformado em workspace de toda a área útil: cards
  distinguem `Já paguei` de `Vou pagar depois`, campos condicionais mostram
  conta ou vencimento, e o resumo lateral explica se a operação criará caixa
  realizado ou uma conta a pagar prevista.
- **Fluxo de caixa:** contas financeiras aparecem com saldo derivado das
  movimentações; o histórico realizado pode ser filtrado por conta e tipo e
  identifica origem, data, descrição, direção e valor. Transferências entre duas
  contas ativas são feitas em modal com máscara monetária e chave idempotente,
  deixando explícito que geram saída + entrada sem se tornarem receita ou
  despesa.
- **Configurações:** contas e formas de pagamento agora possuem grids
  persistentes, status, saldo/taxas, vínculos e ações de inativação com
  confirmação. Criações usam modais curtos; formas expõem tipo, conta de destino,
  taxa percentual e taxa fixa. Contas inativas continuam no histórico e o saldo
  nunca é editável.
- **Confiabilidade e backend:** `POST /expenses` passou a aceitar
  `Idempotency-Key`, corrigindo o conflito com TA-API-002 para despesas já pagas
  que criam saída de caixa. O teste financeiro repete o mesmo comando/chave e
  comprova uma única despesa e uma única movimentação. O BFF passou a encaminhar
  cancelamento de receivables, payables e despesas, além de inativação de contas
  e formas. O OpenAPI documenta a nova proteção; não houve alteração de schema
  ou migration.
- **Modificado:** módulos Web de `finance`, página `/financeiro`, rotas BFF de
  finanças/contas/formas, estilos globais, controller de despesas, teste de
  integração financeiro e `docs/api/openapi.yaml`.
- **Validação:** TypeScript e ESLint do Web, build e 12 suítes/44 testes unitários
  da API e `git diff --check` passaram. A integração financeira passou com 1
  suíte/7 testes; `pnpm test:tenant` passou com 5 suítes/14 testes, incluindo
  isolamento financeiro. O PostgreSQL do `docker-compose` foi iniciado para os
  testes e permanece disponível para a validação local. O build Turbopack não
  foi repetido devido ao bloqueio ambiental já documentado no Bloco 18; nenhuma
  troca para Webpack foi feita.
- **Pendências / retomada:** validar visualmente as seis abas, uma baixa parcial,
  cancelamento, despesa paga/futura, transferência e inativação. Edição de
  lançamentos, mudança auditada de vencimento, recorrência, saldo inicial,
  anexos, conciliação bancária e estorno de despesa já paga não foram inventados:
  não possuem contrato completo nesta fase ou estão classificados como futuros.
  O próximo domínio visual sugerido é o Dashboard/Início.
- **Ajuste visual pós-validação:** os ícones dos estados vazios dentro dos grids
  receberam caixa de 42 px e SVG de 21 px, evitando que ocupem a área da tabela.
  O cabeçalho dos workspaces de nova despesa, conta a receber e conta a pagar
  passou a declarar explicitamente seu layout flex; o botão de fechar permanece
  alinhado ao canto superior direito, ao lado do bloco de título/subtítulo.
  Na segunda revisão visual, o estado vazio passou a empilhar e centralizar
  explicitamente ícone, título e descrição; os workspaces também receberam uma
  separação de 16 px entre o subtítulo do cabeçalho e o card do formulário.

### Bloco 21 — Padronização funcional e visual da tela de Importações

- **Período:** 2026-08-06
- **Status:** concluído — aguardando validação visual e funcional do usuário.
- **Objetivo:** transformar o contrato de importação já disponível na API em um
  fluxo Web seguro, orientado e consistente com os workspaces dos demais
  domínios, sem misturar a listagem com o processo de importação.
- **Listagem e acesso rápido:** Importações agora abre em uma visão de histórico
  com indicadores de arquivos ativos, registros criados e linhas rejeitadas;
  busca por arquivo/tipo, filtros de tipo/status, paginação de 10 itens, grid
  persistente e estados vazios dentro da tabela. Cada linha possui menu contextual de três pontos para
  acessar o relatório. A ação `Nova importação` também foi adicionada ao menu
  global `Novo` e abre diretamente o workspace por `?new=import`.
- **Workspace em etapas:** ao iniciar uma importação, todo o conteúdo da
  listagem é ocultado. O fluxo responsivo usa as etapas Preparar arquivo →
  Revisar dados → Resultado, seleção de entidade por cards com radio button,
  download contextual do modelo CSV e área de upload por clique ou
  arrastar/soltar. Produtos, estoque inicial, clientes, fornecedores, despesas e
  contas a pagar/receber possuem descrições próprias; o campo monetário de total
  esperado aparece somente nos três tipos financeiros aos quais a conciliação
  realmente se aplica e reutiliza a máscara BRL compartilhada.
- **Prévia e confirmação:** a simulação apresenta status, dados identificados e
  erros por campo para cada linha. Decisões de duplicidade aparecem somente para
  produtos, conforme o contrato da API, com opções de usar existente, criar
  novo, registrar alias ou ignorar. Linhas inválidas são claramente marcadas
  como rejeitadas sem impedir o processamento das válidas. A confirmação mantém
  a mesma `Idempotency-Key` em uma repetição da tentativa e envia
  `expectedTotal` quando aplicável.
- **Resultado, relatório e reversão:** a etapa final diferencia criação,
  atualização, itens ignorados e rejeições, além de exibir totais conciliados e
  divergência. O relatório responsivo detalha o resultado por linha e permanece
  acessível pelo histórico. `window.confirm` foi removido; a reversão exige uma
  confirmação explícita em modal, reutiliza chave idempotente, preserva o
  registro para auditoria e comunica que somente efeitos criados serão
  compensados/inativados.
- **Modificado:**
  `apps/web/src/components/imports/import-workspace.tsx`,
  `apps/web/src/app/(app)/importacoes/page.tsx`,
  `apps/web/src/components/layout/app-header.tsx` e
  `apps/web/src/app/globals.css`. Nenhuma alteração de API, schema, migration ou
  regra de negócio foi necessária.
- **Motivo:** a primeira versão Web concentrava preparação, prévia, histórico e
  relatório em uma única coluna, usava select genérico para o tipo, confirmação
  nativa do navegador e não expunha conciliação ou erros detalhados. O novo fluxo
  aplica a hierarquia, responsividade, feedback e separação de contexto exigidos
  pelo Design System sem inventar capacidades fora do contrato existente.
- **Validação:** `pnpm --filter @erp-mafa/web exec tsc --noEmit`,
  `pnpm --filter @erp-mafa/web lint` e `git diff --check` passaram. A API não foi
  modificada e conserva a suíte de integração específica de Importações com 10
  cenários para modelo/prévia, idempotência, duplicidade, estoque inicial,
  conciliação, reversão, permissão e isolamento multiempresa. O build Turbopack
  não foi repetido devido ao bloqueio ambiental já documentado no Bloco 18; não
  houve troca para Webpack.
- **Pendências / retomada:** validar visualmente em desktop e mobile com arquivos
  reais dos sete modelos. Mapeamento livre de colunas, fuzzy matching,
  processamento assíncrono/fila e importação histórica de compras/vendas seguem
  fora deste bloco porque não existem no contrato atual ou são opcionais/futuros
  na BR. O próximo domínio visual sugerido é Financeiro; depois, Dashboard.

### Bloco 20 — Padronização funcional e visual da tela de Estoque

- **Período:** 2026-08-06
- **Status:** concluído — validação visual e funcional aprovada pelo usuário em
  2026-08-06.
- **Objetivo:** transformar Estoque em uma visão operacional clara de saldos e
  movimentações, preservando a regra de que saldo nunca é editado diretamente.
- **Visão de saldos:** a tela agora compõe uma posição para todas as variações do
  catálogo, inclusive produtos que ainda não tiveram movimentação e portanto
  possuem saldo zero. O grid persistente mostra Produto, SKU, situação,
  disponível, reservado, em trânsito e Ações; possui busca por nome/SKU, filtro
  por situação, paginação e estados vazios dentro da própria tabela. Produtos
  inativos continuam identificados no histórico conforme BR §10.7 regra 12.
- **Indicadores e alertas:** os cards mostram variações controladas, produtos em
  estoque baixo e variações sem estoque. Quantidades de unidades diferentes não
  são somadas em um total enganoso. O alerta de mínimo foi preservado e recebeu
  hierarquia visual consistente com o restante do sistema.
- **Ações e ficha:** cada posição possui menu contextual com histórico e, para
  quem tem `adjust_stock`, atalho de ajuste já selecionando a variação. A ficha
  responsiva apresenta saldos, entradas, saídas, ajustes e tabela de
  movimentações com origem, motivo, data e quantidade com sinal.
- **Ajuste de estoque:** o formulário compacto foi substituído por workspace em
  toda a área útil. O usuário escolhe explicitamente Entrada ou Saída, produto e
  quantidade absoluta, visualiza saldo atual/delta/saldo resultante e informa
  justificativa. Saída acima do disponível é impedida no web e continua
  obrigatoriamente bloqueada pela API; confirmação usa chave idempotente e gera
  movimentação/auditoria imutáveis.
- **Backend e contratos:** `GET /inventory/movements` passou a incluir a
  identificação da variação/produto e os dados do ajuste manual (motivo e
  sinalização de aprovação), mantendo filtro opcional por variante, permissão
  `view_inventory` e escopo por `company_id`. OpenAPI, dicionário de dados e o
  teste de integração foram atualizados.
- **Validação:** lint e TypeScript da API e do web passaram; 12 suítes/44 testes
  unitários e 14 suítes/87 testes de integração passaram; `git diff --check`
  passou. O build Turbopack não foi repetido pelo bloqueio ambiental já isolado
  no Bloco 18; nenhuma troca para Webpack foi feita.
- **Pendências / retomada:** validar visualmente filtros, paginação, ficha e
  ajuste positivo/negativo. Reservas, transferências entre estoques, lotes,
  validade e bucket separado para avarias permanecem fora desta rodada porque a
  BR os classifica como futuros ou o modelo atual ainda não oferece o fluxo
  correspondente.

### Bloco 19 — Padronização funcional e visual da tela de Fornecedores

- **Período:** 2026-08-06
- **Status:** concluído — validação visual e funcional aprovada pelo usuário em
  2026-08-06.
- **Objetivo:** aplicar a Fornecedores o padrão de CRUD consolidado em Produtos e
  Clientes, com histórico comercial, formulário responsivo e ações autorizadas.
- **Listagem e ações:** o componente legado com edição inline foi substituído por
  um grid persistente com Fornecedor/documento, contato, WhatsApp, e-mail, status
  e coluna de Ações fixa. Estados vazio e sem resultado permanecem dentro da
  tabela. O botão `Novo fornecedor` ocupa o mesmo bloco de ação de Produtos e
  Clientes. O menu contextual oferece ficha para `view_purchasing` e oculta
  edição/status de quem não possui `manage_purchasing`.
- **Cadastro e edição:** criação e edição ocupam toda a área útil e escondem
  métricas, busca e listagem. Identificação e contato comercial foram separados
  em seções alinhadas e responsivas. Campos opcionais agora aceitam `null`, o que
  permite limpar documento, contato, telefones e e-mail sem apagar o fornecedor.
- **Ficha e indicadores:** o modal mostra dados comerciais, cinco compras
  recentes, compras válidas, compra média, produtos fornecidos, última compra,
  total comprado e saldo a pagar. Valores consolidados são calculados no backend
  com `Prisma.Decimal`; compras em moeda estrangeira usam `exchange_rate` para o
  resumo em BRL, enquanto a compra recente preserva sua moeda de origem.
- **Backend e segurança:** adicionado `GET /purchasing/suppliers/:id`, protegido
  por `view_purchasing` e filtrado por `company_id`. A API passou a rejeitar
  fornecedores inativos em criação/edição de compras e clientes inativos em
  criação/edição de vendas; os filtros visuais agora possuem a mesma garantia no
  backend. Inativação continua lógica e preserva todo o histórico.
- **Documentação:** OpenAPI e dicionário de dados descrevem a ficha agregada,
  campos anuláveis e indicadores. Prazo médio, atrasos e qualidade percebida não
  foram exibidos: a BR §10.5 os classifica como futuros e o modelo atual ainda
  não registra previsão logística nem avaliação do fornecedor.
- **Validação:** lint e TypeScript da API e do web passaram; 12 suítes/44 testes
  unitários e 14 suítes/87 testes de integração passaram; `git diff --check`
  passou. O build Turbopack não foi repetido porque a rodada anterior já isolou o
  bloqueio ambiental de abertura de porta no processamento de CSS, sem relação
  com os tipos ou módulos alterados e sem autorização para trocar de bundler.
- **Pendências / retomada:** validar visualmente listagem, busca, criação, edição,
  ficha, indicadores e mudança de status com dados locais. Endereço, país,
  observações e prazo médio exigem evolução do domínio/migration e permanecem
  registrados para uma fase própria.

### Bloco 18 — Padronização funcional e visual da tela de Clientes

- **Período:** 2026-08-06
- **Status:** concluído — validação visual e funcional aprovada pelo usuário em
  2026-08-06.
- **Objetivo:** transformar Clientes no segundo cadastro-base do padrão de CRUD,
  com consulta de relacionamento, formulário responsivo, ações seguras e
  preservação do histórico após inativação.
- **Listagem e ações:** a tela agora mantém o grid visível nos estados vazio e
  sem resultado, com Cliente, contato principal, e-mail, nascimento, status e
  coluna de Ações fixa. O menu de três pontos oferece `Visualizar` para quem tem
  `view_customers` e oculta `Editar`/`Inativar`/`Reativar` de quem não possui
  `manage_customers`. A antiga edição inline e a marcação inválida de `<section>`
  dentro do `<tbody>` foram removidas.
- **Cadastro e edição:** o formulário passou a ocupar toda a área útil e esconde
  métricas, busca e listagem enquanto estiver aberto. Os campos foram agrupados
  em Identificação e Contatos, com alinhamento/responsividade, possibilidade de
  limpar dados opcionais e orientação de proteção de dados. E-mail ou telefone
  repetido na página gera um alerta de possível duplicidade, sem impedir que o
  usuário confirme o cadastro, conforme BR §10.9 regra 3.
- **Ficha do cliente:** o modal apresenta contatos, status, histórico das cinco
  vendas mais recentes e indicadores de compras registradas, ticket médio,
  produtos diferentes, última compra, total comprado e saldo em aberto. Datas de
  nascimento são tratadas como datas civis para não sofrer deslocamento pelo
  fuso horário.
- **Backend e segurança:** adicionado `GET /customers/:id`, protegido por
  `view_customers` e sempre filtrado pelo `company_id`. Totais e saldos são
  calculados no backend com `Prisma.Decimal`; a resposta não mistura tenants.
  Os schemas de criação/edição passaram a aceitar `null` nos campos opcionais,
  permitindo removê-los sem apagar o cliente. OpenAPI, dicionário de dados e
  testes de integração foram atualizados.
- **Validação:** lint e TypeScript da API e do web passaram; 12 suítes/44 testes
  unitários e 14 suítes/84 testes de integração passaram; `git diff --check`
  passou. O build Turbopack foi tentado dentro e fora do sandbox, mas o processo
  interno de CSS falhou ao tentar abrir uma porta (`Operation not permitted`);
  não houve troca para Webpack e as validações estáticas permaneceram aprovadas.
- **Pendências / retomada:** validar visualmente a listagem, criação, edição,
  ficha e mudança de status com dados locais. Endereço, observações, tags e
  preferências constam na visão ampla da BR §10.9, mas não existem no modelo de
  dados atual do MVP; incluí-los exige uma evolução de domínio com migration e
  será planejado separadamente, sem inventar campos apenas no frontend.
- **Ajuste após validação visual:** o botão `Novo cliente` foi retirado de baixo
  da busca e movido para o mesmo bloco de ação usado em Produtos, logo após o
  título e antes das métricas, alinhado à direita. Ao abrir o formulário, esse
  bloco continua oculto junto com o restante da listagem.

### Bloco 17 — Padronização funcional e visual da tela de Produtos

- **Período:** 2026-08-06
- **Status:** concluído — fluxo aprovado pelo usuário antes do avanço para
  Clientes.
- **Objetivo:** transformar Produtos no cadastro-base do padrão de CRUD aprovado
  em Vendas e Compras, expondo apenas operações suportadas e preservando custo,
  estoque, histórico e isolamento multiempresa.
- **Listagem:** o grid permanece visível vazio ou sem resultado de busca e
  mostra Produto/unidade, SKU, Categoria, Preço de venda, Status e a coluna de
  Ações fixa à direita. O estado vazio orienta o primeiro cadastro; busca sem
  resultado oferece limpar o filtro. Métricas e paginação existentes foram
  preservadas.
- **Ações e ficha:** os botões inline foram substituídos pelo menu contextual de
  três pontos. `Visualizar` está disponível a quem consulta o catálogo e abre
  uma ficha responsiva com classificação, variações, controle de estoque, saldo
  condicionado a `view_inventory`, preço, custo calculado, margem e histórico
  completo de preços. `Editar cadastro`, `Reprecificar` e
  `Inativar/Reativar` aparecem somente com `manage_catalog`; reprecificação e
  mudança de status usam dialogs acessíveis e confirmação explícita.
- **Formulário:** criação e edição passaram a ocupar a área de trabalho, sem a
  listagem ao fundo. O formulário agora inclui categoria, marca, unidade,
  estoque mínimo e preço inicial com máscara de Real. Custo aparece apenas como
  informação calculada. Edição permite remover categoria, marca e estoque
  mínimo; preço continua no fluxo de reprecificação com motivo e histórico.
- **Backend e segurança:** adicionado `GET /catalog/products/{id}` com histórico
  completo de preços e escopo obrigatório da empresa. A listagem continua
  retornando somente o preço vigente para não aumentar o payload dos seletores.
  A API de Compras e Vendas agora rejeita variantes cujo produto esteja inativo,
  e os seletores web ocultam esses produtos, cumprindo BR §10.3 regra 3 também
  no backend. O OpenAPI e os testes de catálogo/tenant foram atualizados.
- **Validação:** ESLint dos arquivos da API, TypeScript da API sem emissão, lint
  web, TypeScript web, 12 suítes/44 testes unitários e `git diff --check`
  passaram. A suíte de integração não iniciou porque `erp_mafa_test` continua
  indisponível em `localhost:5432` (`P1001`). O build Nest com emissão não foi
  repetido porque o diretório `dist` estava em uso pelo processo local em watch
  (`ENOTEMPTY`); a validação TypeScript equivalente passou sem alterar esse
  processo.
- **Pendências / retomada:** validar visualmente o grid, cadastro, ficha,
  reprecificação e estados com dados locais; executar integração e tenant quando
  o PostgreSQL de testes estiver disponível. Após a aprovação visual do usuário,
  concluir o bloco e seguir para Clientes.
- **Incidente local de login:** o `502` retornado pelo web não era uma falha de
  credenciais ou do fluxo de autenticação. O web estava ativo na porta `3000`,
  mas a API não iniciou na `3001` porque o PostgreSQL local estava parado
  (`Prisma P1001` em `localhost:5432`). O serviço `postgres` foi iniciado pelo
  Docker Compose e a API foi reiniciada; `GET /api/v1` respondeu `200 OK`. Não
  foi necessária alteração de código para corrigir o incidente.
- **Ajustes após validação visual:** o ícone compartilhado de ações passou a
  desenhar três pontos preenchidos e com maior contraste, garantindo que o menu
  contextual fique identificável na listagem de Produtos e nos demais grids que
  usam o mesmo componente. O workspace de criação/edição de produto também
  deixou de usar os limites concorrentes de `960px`/`1100px` e agora ocupa toda
  a área útil da página, mantendo a quebra responsiva dos campos.
- **Validação dos ajustes visuais:** lint e TypeScript sem emissão do web
  passaram; `git diff --check` passou.

### Bloco 16 — Padronização funcional e visual da tela de Compras

- **Período:** 2026-08-06
- **Status:** concluído — fluxo aprovado pelo usuário antes do avanço para
  Produtos.
- **Objetivo:** aplicar à tela de Compras o padrão aprovado em Vendas, mantendo
  as regras específicas de recebimento, custo calculado e estoque derivado.
- **Listagem e UI:** a tabela agora permanece visível no estado vazio e exibe
  Compra/data, Fornecedor, Status, Itens, Total e Ações. O fornecedor usa o
  fallback `Não informado`; a soma apresentada considera mercadorias e custos
  adicionais já rateados. Foram mantidos os três indicadores superiores e
  adicionado o mesmo menu contextual acessível de três pontos usado em Vendas.
  A visualização abre uma ficha responsiva com fornecedor, moeda, itens,
  quantidades pedidas/recebidas, custos unitários, histórico de recebimentos e
  resumo da compra. Ícones, cores semânticas, estados e responsividade reutilizam
  os componentes e tokens existentes.
- **Edição e cancelamento:** `Editar rascunho` remonta o wizard preenchido e usa
  o novo `PATCH /purchasing/purchases/{id}`. Somente `draft` pode ser editado;
  itens substituídos recebem `deleted_at`, sem exclusão física, e a operação
  gera `purchase.draft_updated`. `Cancelar compra` aparece apenas em `draft` ou
  `ordered`, exige confirmação, usa idempotência e registra
  `purchase.cancelled`. Compras parcial ou totalmente recebidas não mostram
  cancelamento porque o estorno de estoque/custo ainda não foi implementado,
  conforme BR §10.6.6 e o contrato já existente. Não foi criada ação Excluir.
- **Backend e contratos:** os detalhes de compra agora retornam produto/variante
  dos itens ativos para suportar a ficha visual. Foram adicionadas rotas BFF de
  edição e cancelamento, documentação OpenAPI, eventos no dicionário de dados e
  cenários de integração para edição por estado e isolamento multiempresa.
- **Correção posterior:** o cálculo do total da listagem foi movido para a
  própria página servidor. Ele havia sido exportado pelo componente cliente de
  ações, o que fazia o Next.js bloquear sua execução após existir uma compra na
  lista (`Attempted to call ... from the server`). O cálculo da ficha continua
  local ao componente cliente, sem atravessar a fronteira Server/Client.
- **Ajuste de visibilidade das ações:** a coluna compacta de ações passou a
  permanecer fixa à direita da tabela, evitando que o botão de três pontos fique
  fora da área visível em larguras menores. O mesmo tratamento foi aplicado em
  Vendas para preservar o padrão; no mobile a célula volta ao fluxo do card.
- **Validação:** build da API, lint web, TypeScript web com `tsc --noEmit`, 12
  suítes/44 testes unitários da API e `git diff --check` passaram. A suíte de
  integração não iniciou porque o PostgreSQL de testes em `localhost:5432`
  permanece desligado (`P1001`). O build Turbopack foi novamente impedido pelo
  ambiente ao tentar abrir porta interna durante o PostCSS (`Operation not
  permitted`), a mesma restrição registrada no Bloco 15.
- **Pendências / retomada:** validar visualmente listagem, menu, ficha e edição
  com dados locais; executar `pnpm --filter @erp-mafa/api test:integration` e
  `pnpm test:tenant` quando o banco de testes estiver disponível. Após a revisão
  do usuário, decidir se o recebimento parcial precisa de uma ação dedicada na
  listagem ou continuará fora do fluxo rápido do MVP.

### Bloco 15 — Revisão funcional e visual da tela de Vendas

- **Período:** 2026-08-06
- **Status:** concluído — fluxo aprovado pelo usuário antes do avanço para
  Compras.
- **Objetivo:** revisar a tela de Vendas ponta a ponta, acrescentando ações e
  detalhes ausentes sem violar imutabilidade, estoque derivado ou financeiro.
- **Modificado nesta etapa:** a tabela ganhou coluna de ações. `Visualizar` está
  disponível a quem pode consultar vendas e abre um dialog responsivo com
  cliente, canal, status, itens, pagamento, subtotal, desconto e total. `Editar`
  aparece somente para rascunhos e reabre o wizard preenchido; a API recebeu
  `PATCH /sales/{id}`, restrito a `manage_sales` e ao status `draft`. Itens
  substituídos são inativados (`deleted_at`) em vez de apagados e a alteração é
  auditada como `sale.draft_updated`. `Cancelar` aparece somente para rascunhos
  e confirmadas, exige confirmação explícita e usa idempotência.
- **Cancelamento e regra de exclusão:** não foi criado botão Excluir, porque BR
  §10.10.20 e a regra de integridade nº 9 proíbem apagar uma venda confirmada.
  O cancelamento mantém o registro e muda seu estado. Foi corrigida uma lacuna
  anterior do backend: ao cancelar venda confirmada, a mesma transação agora
  recompõe o estoque, cria saídas financeiras negativas correspondentes às
  entradas originais e registra `sale.cancelled` em auditoria.
- **Permissões e isolamento:** visualização continua protegida por `view_sales`;
  edição e cancelamento por `manage_sales`, com checagem real na API. O novo
  teste de tenant cobre tentativa de editar pela empresa errada.
- **Documentação:** `docs/api/openapi.yaml` documenta edição de rascunho e o
  cancelamento idempotente com estorno financeiro; o dicionário de dados inclui
  os novos eventos de auditoria.
- **Refinamento de UI/UX:** os botões soltos da coluna de ações foram
  substituídos por um menu contextual acessível de três pontos, construído com
  `@radix-ui/react-dropdown-menu`. Cada opção possui ícone, descrição curta e
  cor semântica; opções de edição e cancelamento continuam ocultas quando o
  estado ou a permissão não permitem a operação. O dialog de visualização foi
  redesenhado como uma ficha responsiva de venda, com cabeçalho e status,
  resumo de cliente/canal/quantidade, cards de itens e pagamento e painel
  financeiro destacado. Todos os estilos reutilizam os tokens existentes.
- **Correção de edição:** o wizard agora é remontado com uma chave vinculada à
  venda selecionada. Assim, navegar pela ação `Editar rascunho` reaplica os
  dados da venda e abre o formulário, em vez de preservar o estado fechado da
  renderização anterior.
- **Fechamento da listagem:** adicionada a coluna `Cliente`, usando
  `Consumidor final` quando a venda não possui cliente associado. O estado sem
  vendas passou a ser exibido dentro da própria tabela, preservando cabeçalho,
  largura das colunas e contexto visual. Quando também não há produtos, a mesma
  área orienta sobre o cadastro necessário. O estado “nenhum resultado” não foi
  simulado porque Vendas ainda não possui busca ou filtros contratados.
- **Validação:** build da API, build web Next.js 16.3/Turbopack, lint web,
  12 suítes/44 testes unitários da API e `git diff --check` passaram. Os testes
  de integração foram atualizados para edição, isolamento e estorno de caixa,
  mas não puderam executar porque o PostgreSQL de testes em `localhost:5432`
  está desligado (`P1001`). Executar `pnpm --filter @erp-mafa/api
  test:integration` e `pnpm test:tenant` quando o banco estiver disponível.
- **Validação do refinamento:** `pnpm --filter @erp-mafa/web lint`,
  `pnpm --filter @erp-mafa/web build` (Next.js 16.3 com Turbopack) e
  `git diff --check` passaram após o menu, o novo dialog e a correção de edição.
- **Validação do fechamento da listagem:** lint web, TypeScript com `tsc
  --noEmit` e `git diff --check` passaram. Uma nova execução do build Turbopack
  foi impedida pelo ambiente ao processar CSS (`binding to a port: Operation
  not permitted`), inclusive fora do sandbox; o build completo imediatamente
  anterior a este ajuste já estava aprovado.
- **Pendências / retomada:** validar visualmente os dialogs e ações com dados
  locais; continuar a revisão da tela de Vendas conforme os próximos pontos do
  usuário. O bloco permanece em andamento.

### Bloco 12 — Sidebar agrupada e colapsável

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** aplicar à navegação lateral a referência visual fornecida pelo
  usuário, mantendo o controle de acesso por permissão e a responsividade atual.
- **Modificado:** a sidebar passou a organizar os destinos em Visão geral,
  Comercial, Suprimentos e Financeiro, com separadores, ícones de mesmo traço,
  chevrons e estado ativo em acento dourado translúcido. O cabeçalho ganhou
  marca maior e controle funcional de recolher/expandir; o rodapé exibe o nome
  e o papel reais da sessão. No modo recolhido, a largura do shell acompanha a
  sidebar e os rótulos ficam disponíveis como `title` nos ícones.
- **Motivo:** a referência deixa a hierarquia de navegação mais limpa e reduz a
  carga visual, especialmente para os módulos operacionais mais usados.
- **Decisão visual:** o texto do Design System indica `accent-subtle` no item
  ativo, mas a referência aprovada pede fundo escuro. Foi usada uma mistura
  translúcida do `--brand-accent` sobre a superfície neutra escura, sem criar
  cor solta nem trocar a paleta funcional do produto.
- **Validação:** `pnpm --filter @erp-mafa/web lint`,
  `pnpm --filter @erp-mafa/web exec tsc --noEmit` e `git diff --check` passaram.
- **Ajuste posterior:** após revisão visual do usuário, a sidebar retornou à
  densidade original do ERP (248px, texto de 14px e ícones de 19px). Cabeçalho,
  marca, controle, rodapé e altura das linhas foram compactados para exibir o
  nome completo da loja, preservando a nova hierarquia e os estados visuais.
- **Ajuste fino:** o controle de expandir no modo recolhido foi centralizado na
  largura de 76px da sidebar.
- **Pendências / retomada:** nenhuma para a sidebar; o build Turbopack completo
  permanece condicionado à limitação local já registrada no Bloco 11.

### Bloco 13 — Header com busca rápida e ações

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** modernizar a barra superior com referência visual aprovada,
  sem fingir que existe uma busca global que a API ainda não oferece.
- **Modificado:** criado o header de aplicação com marca da empresa, busca rápida
  por escopo (Produtos, Clientes ou Fornecedores) e botão “Novo”. A busca leva
  para as listagens existentes já filtradas por `q`. O botão abre um dialog
  acessível, baseado na primitive `@radix-ui/react-dialog` do shadcn/ui, e mostra
  somente ações que o perfil pode executar; cada ação abre a respectiva tela
  operacional. Foram adicionados os estilos tokenizados de header, dialog e
  opções de ação, incluindo redução de movimento e comportamento mobile.
- **Motivo:** reduzir passos até consultas e operações frequentes, mantendo a
  autorização no backend e evitando um campo de busca global que não entregaria
  o resultado prometido.
- **Decisão técnica:** foi instalada apenas a dependência de dialog do Radix, sem
  migração dos componentes existentes. Isso resolve a necessidade de modal
  acessível e aproxima a base da decisão arquitetural de usar shadcn/ui de forma
  incremental.
- **Pendência:** uma busca global real (produtos, clientes, fornecedores, vendas
  etc. na mesma consulta) exige novo módulo/endpoint multiempresa, documentação
  e testes próprios; não foi simulada nesta interface.
- **Validação:** `pnpm --filter @erp-mafa/web lint`,
  `pnpm --filter @erp-mafa/web exec tsc --noEmit` e `git diff --check` passaram.
- **Ajuste posterior:** o container do header deixou de usar borda externa,
  sombra e margem de card flutuante. Voltou a integrar a barra superior da
  aplicação, preservando a nova composição interna.
- **Ajuste posterior:** o ícone de “+” do botão Novo foi isolado em contêiner
  próprio para garantir sua visibilidade. As ações do dialog agora passam o
  parâmetro `new` para a rota e abrem diretamente o formulário correto (Venda,
  Compra, Produto, Cliente, Fornecedor, Despesa, Recebimento ou Ajuste), ainda
  condicionadas às mesmas permissões que controlam os comandos no backend.
- **Correção posterior:** a busca rápida deixou de depender de `router.push` no
  cliente e passou a submeter um formulário `GET` nativo para a listagem do
  escopo selecionado. Enter agora funciona também antes da hidratação do React.
- **Correção posterior:** o selo “Enter” foi transformado em botão real de envio
  da busca, com cursor, hover e rótulo acessível.

### Bloco 14 — Listagens operacionais e wizards de CRUD

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** aplicar as referências aprovadas às listagens e aos fluxos de
  Venda/Compra, preservando os dados, permissões e comandos hoje disponíveis.
- **Modificado:** criada uma faixa reutilizável de indicadores para listagens.
  Produtos, Clientes e Fornecedores mostram totais, ativos e resultados atuais;
  Vendas e Compras mostram apenas métricas calculadas do histórico retornado
  pela API. Vendas também passou a exibir data/hora abaixo do identificador.
  Os wizards de Venda e Compra ganharam layout de duas colunas no desktop:
  tarefa/etapa à esquerda e resumo persistente à direita; no mobile o resumo
  permanece acessível acima do conteúdo. A estrutura de etapas existente e a
  lógica de idempotência, custo calculado e estoque derivado foram preservadas.
- **Não aplicado nesta rodada:** filtros por status/período, exportação e
  paginação em Vendas/Compras não têm contratos de API; desconto, parcelas,
  observações e frete de venda também não existem no comando atual. Esses
  controles não foram simulados na interface para evitar promessas sem efeito.
- **Validação:** `pnpm --filter @erp-mafa/web lint`,
  `pnpm --filter @erp-mafa/web exec tsc --noEmit` e `git diff --check` passaram.
- **Ajuste posterior:** quando um wizard ou formulário de criação é aberto, a
  listagem, os indicadores e a busca da respectiva tela passam a ficar ocultos,
  mantendo o foco no fluxo em andamento. Venda ganhou cartões de forma de
  pagamento com radio button e estado selecionado; outros cartões só serão
  adicionados quando houver dados/ações correspondentes no contrato atual.
- **Reformulação visual dos wizards:** os fluxos de Venda e Compra deixaram de
  usar a superfície compacta de formulário dentro da listagem e passaram a
  ocupar toda a área útil da página, com título próprio, indicador de progresso
  ampliado, etapa principal em card, resumo persistente e barra de ações clara.
  Campos de item agora têm alturas e larguras consistentes; cada etapa ganhou
  título, orientação contextual e revisão final. Em Compra, a decisão sobre
  frete passou a usar cartões com radio button (`Sem frete` ou `Informar frete`),
  exibindo o valor somente quando aplicável. O layout responde em três faixas:
  resumo lateral e fixo no desktop, resumo horizontal abaixo do formulário em
  telas médias e controles totalmente empilhados no celular.
- **Motivo da reformulação:** a composição anterior ainda parecia um formulário
  auxiliar comprimido e não reproduzia a hierarquia, o aproveitamento de tela e
  a experiência dedicada mostrados nas referências aprovadas.
- **Validação da reformulação:** `pnpm --filter @erp-mafa/web build` (Next.js
  16.3 com Turbopack), `pnpm --filter @erp-mafa/web lint`,
  `pnpm --filter @erp-mafa/web exec tsc --noEmit` e `git diff --check` passaram.
- **Ajuste de campos e progresso:** criado `SelectField`, seletor compartilhado
  com altura igual à dos inputs, chevron próprio e estados de hover/foco. Ele
  foi aplicado aos wizards e aos formulários operacionais de baixa financeira,
  despesa e ajuste de estoque. O seletor compacto do header e os seletores
  densos da tabela de importação preservam suas variantes específicas porque o
  componente completo com rótulo não se aplica a esses contextos. O progresso
  dos wizards teve sua estrutura corrigida: os conectores agora ficam depois do
  rótulo de cada etapa e alinhados ao centro dos círculos, desaparecendo no
  mobile em vez de atravessar o conteúdo.
- **Ajuste monetário e desconto:** criado `CurrencyInput` conforme DS-FORM-003,
  com máscara brasileira em tempo real, entrada direta por dígitos e valor
  decimal limpo enviado pelo formulário. Todos os campos monetários editáveis
  atuais do web foram migrados: preço unitário de Venda, custo unitário e frete
  de Compra, reprecificação, despesas, contas a receber/pagar, juros, descontos
  e baixas. Venda passou a expor o desconto geral já suportado pela API, separado
  do preço unitário e limitado ao subtotal no fluxo; subtotal, desconto e total
  líquido aparecem no resumo. O desconto por item permanece fora deste wizard
  simples, pois o Documento de Negócio permite desconto direto geral no MVP.
- **Decisão de negócio:** preço livre não substitui desconto. O preço informa o
  valor unitário negociado; o desconto precisa permanecer explícito para receita
  bruta/líquida, margem e auditoria. A política configurável de limite e aprovação
  para descontos elevados ainda não existe e deve ser tratada em bloco próprio
  de API, permissões, configuração e testes antes de ser apresentada na UI.
- **Validação dos ajustes:** `pnpm --filter @erp-mafa/web build` (Turbopack),
  `pnpm --filter @erp-mafa/web lint`, `pnpm --filter @erp-mafa/web exec tsc
  --noEmit` e `git diff --check` passaram.
- **Padronização global de seletores:** todos os elementos `<select>` do web
  passaram a ser renderizados pelo componente compartilhado. `SelectField`
  atende formulários com rótulo e ajuda; `SelectControl` reutiliza a mesma
  anatomia, chevron e estados nos contextos compactos do header e das decisões
  em tabela da Importação. A configuração financeira também foi reorganizada
  para consumir o componente sem alterar seus contratos ou permissões.
- **Correção de alinhamento dos campos:** `.field` agora se alinha pelo início e
  dimensiona apenas o próprio conteúdo dentro dos grids. Assim, a linha de ajuda
  ou validação fica abaixo de seu controle sem distribuir altura adicional entre
  rótulo e input; os inputs vizinhos permanecem alinhados pelo topo mesmo quando
  somente um deles possui texto auxiliar.
- **Correção visual pontual dos wizards:** os campos de quantidade de Venda e
  Compra deixaram de aninhar o input dentro do label e agora usam a mesma
  anatomia `label → controle` dos demais campos, restaurando o espaçamento de
  8px. Na grade de Dados gerais, as três colunas passaram a compartilhar faixas
  explícitas para rótulo, controle de 46px e texto auxiliar; o desconto permanece
  alinhado a Cliente e Canal mesmo tendo uma orientação abaixo do campo.
- **Correção de navegação do wizard:** o botão `Continuar` e o submit final agora
  têm identidades e tipos explícitos, evitando que o React reaproveite o mesmo
  elemento como submit durante a troca da etapa 2 para a 3. O handler do
  formulário também bloqueia qualquer conclusão fora da etapa de confirmação;
  Enter nas etapas anteriores apenas valida e avança. Venda só é registrada por
  `Concluir venda` na terceira etapa. A mesma proteção foi aplicada ao wizard de
  Compra por compartilhar a estrutura suscetível ao problema.
- **Validação da padronização global:** não restaram `<select>` fora da
  implementação compartilhada. Build Next.js 16.3/Turbopack, lint, TypeScript e
  `git diff --check` passaram.
- **Pendências / retomada:** criar um bloco de API/documentação/testes quando
  filtros, exportação ou campos adicionais de venda forem priorizados.

### Bloco 11 — Refinamento visual e UX da web

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** alinhar o shell e as telas ao Design System e aos wireframes.
- **Modificado:** barra lateral em `neutral-900`, com acento no item ativo, e
  símbolos tipográficos substituídos por ícones SVG consistentes. O dashboard
  ganhou hierarquia de período, cards e alertas acionáveis; componentes
  compartilhados de campo, tabela e badge receberam foco, hover e tipografia
  alinhados aos tokens para beneficiar todas as listagens e formulários. A
  fundação CSS foi normalizada em torno de grids/flex: espaçamento consistente
  em cards, formulários, campos, ações e conteúdo central, com `gap` no lugar
  de margens dispersas.
- **Motivo:** a apresentação visual não acompanhava a qualidade da base funcional.
- **Validação:** lint web e `git diff --check` passaram.
- **Continuação:** Produtos, Clientes e Fornecedores agora compartilham uma
  superfície de busca com campo e ação alinhados. As ações de cada linha foram
  separadas das ações do cabeçalho para preservar o alinhamento de seu contexto.
  Estados vazios receberam marcador visual tokenizado, enquanto os wizards de
  compra e venda passaram a agrupar melhor os itens e o resumo do valor.
- **Continuação operacional:** Estoque e Financeiro receberam seções explícitas
  com título, contexto e espaçamento próprio. A configuração financeira agora
  identifica a relação entre contas e formas de recebimento e mostra um estado
  vazio orientativo quando não há contas. Foram também refinados o hover do
  fechamento de formulários, a leitura de badges em tabela e o comportamento
  dessas seções no mobile.
- **Continuação de layout:** os acionadores de Produto, Compra, Venda e Ajuste
  de Estoque foram retirados do fluxo lateral do cabeçalho. Fechados, ficam
  alinhados como ação principal; abertos, seus formulários ocupam uma área de
  trabalho abaixo do título e antes da listagem, sem reduzir a leitura do
  contexto ou da tabela. A regra é compartilhada por `page-workspace-action`.
- **Continuação de Importações:** a tela foi reorganizada em áreas de preparo,
  prévia, histórico e relatório. A prévia destaca as contagens de linhas prontas,
  pendentes de decisão e com erro; cada duplicidade agora apresenta sua decisão
  em um controle visualmente separado. O histórico inclui data/hora e o relatório
  usa indicadores para criação, atualização, rejeição e conciliação, mantendo o
  aviso de que a reversão é rastreável e não apaga registros.
- **Continuação de cadastros e acesso:** os formulários de login e cadastro
  receberam o mesmo espaçamento vertical dos formulários operacionais (eles não
  usam `form-card`, portanto precisavam de uma regra própria). A ação de criar
  Cliente/Fornecedor passou a ter toolbar dedicada e a edição dentro da tabela
  ganhou superfície, padding e `gap` próprios, inclusive no mobile.
- **Continuação do shell responsivo:** a barra superior agora permanece visível
  durante a rolagem e lida com nomes longos de empresa sem quebrar o layout. A
  navegação móvel passou a usar exatamente a quantidade de itens liberados para
  o perfil, sem coluna vazia, e respeita a área segura inferior do aparelho.
  Estados de foco também cobrem `select` e `textarea`.
- **Continuação de estados de erro:** a tela global e as listagens usam agora o
  mesmo estado orientativo, com sinal visual de atenção, mensagem contextual e
  ação para nova tentativa. Produtos, Clientes e Fornecedores também passaram a
  renderizar esse estado dentro de `page-content`, corrigindo o desalinhamento
  que ocorria quando uma dessas rotas falhava.
- **Auditoria e decisão de componentes:** a revisão final eliminou o utilitário
  visual avulso que restava na paginação e deu tratamento tokenizado ao aviso de
  custo calculado. A decisão para o MVP é **não migrar para shadcn/ui agora**:
  a base atual já oferece campos, botões, cards, tabelas, estados, responsividade
  e ícones consistentes sobre os tokens oficiais. Introduzir shadcn neste ponto
  duplicaria componentes e CSS, sem cobrir uma lacuna funcional. Reavaliar quando
  houver necessidade concreta de primitives complexas ainda ausentes (por exemplo,
  dialog acessível, combobox com busca ou menu contextual).
- **Motivo da continuação:** reduzir a sensação de tabelas e formulários soltos,
  deixando os pontos de entrada, revisão e confirmação com a mesma hierarquia.
- **Pendências / retomada:** refinar as páginas operacionais restantes e rodar a
  validação final de lint/build do pacote visual. O lint passou nesta rodada; a
  nova execução do build Turbopack deixou de estar bloqueada, mas falha antes da
  checagem do projeto ao tentar criar o processo/porta auxiliar em
  `fontmono_*.module.css` (`Operation not permitted`). A repetição fora do
  isolamento teve o mesmo resultado; não é erro de lint/TypeScript das telas e
  nenhum arquivo temporário foi removido à força.

### Bloco 9 — Interface web de importação e conciliação

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** concluir a Fase 6 na web sobre os contratos de importação já
  existentes: baixar modelo CSV, enviar para simulação, revisar erros e
  duplicidades, confirmar com idempotência, consultar o relatório conciliado e
  reverter antes do aceite final.
- **Modificado:** criada a rota `/importacoes`, o BFF autenticado em
  `/api/imports/[...path]` e a entrada de navegação, todos condicionados à
  permissão `manage_imports`. A interface baixa o modelo CSV, envia o arquivo
  multipart para preview, exibe erros por linha, obriga uma decisão explícita
  para cada duplicidade e confirma com `Idempotency-Key`. Também apresenta o
  histórico, o relatório com contagens/reconciliação e a reversão soft com
  confirmação explícita. Foram incluídos `loading.tsx` e `error.tsx` próprios.
- **Motivo:** o Bloco 8 concluiu a API de importação, mas o requisito de negócio
  BR §10.19 começa pela operação guiada do usuário e ainda não existe uma tela
  web para executar a migração das planilhas da MAFA Store.
- **Validação:** `pnpm --filter @erp-mafa/web lint` passou; `pnpm test` passou
  (12 suítes, 44 testes); `pnpm --filter @erp-mafa/web build` passou com
  Next.js 16.3 e Turbopack; `git diff --check` passou. A API não foi alterada:
  a interface consome exclusivamente os endpoints de imports já cobertos pelo
  Bloco 8 (14 suítes de integração, 79 testes, incluindo permissões e tenant).
- **Pendências / retomada:** exportação básica (BR §10.20) não faz parte deste
  bloco; deverá ser planejada separadamente após a interface de importação.

### Bloco 10 — Permissão de importação para administração

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** permitir que proprietários e administradores executem a
  migração assistida de dados da empresa.
- **Modificado:** a role `admin` passou a receber `manage_imports` no seed de
  roles; a role `owner` já possuía a mesma permissão.
- **Motivo:** decisão explícita do responsável pelo projeto. A implementação
  anterior restringia a permissão ao proprietário, enquanto o registro do
  Bloco 8 já descrevia owner/admin.
- **Validação:** `pnpm --filter @erp-mafa/api exec tsx prisma/seed.ts` foi
  executado com sucesso contra o banco local, atualizando as roles existentes
  via `upsert`.
- **Pendências / retomada:** usuários já autenticados devem renovar a sessão
  (sair e entrar novamente) para que o JWT passe a carregar a nova permissão.

### Bloco 8 — Fase 6: Importação e conciliação (migração da MAFA Store)

- **Período:** 2026-08-06
- **Status:** concluído (só API — sem tela no web ainda)
- **Objetivo:** implementar o escopo técnico exato de BR §10.19 (importação) e §34.8 (critérios
  de aceite de migração/conciliação), não uma interpretação livre — dry-run obrigatório, erro
  por linha/coluna, casamento de duplicidade de produto por alias (RN-IMP-001/002), estoque
  inicial gerando movimentação, idempotência, reversão antes do aceite final.
- **Modificado:** modelos `ImportJob`/`ImportRow` (schema.prisma + migration, com RLS aplicado
  explicitamente já que a migration de RLS anterior só cobriu tabelas pré-existentes);
  `apps/api/src/modules/imports/` (`imports.service.ts`, `imports.controller.ts`,
  `importers/` — um por tipo de entidade: product, initial_stock, customer, supplier, expense,
  payable, receivable — cada um reaproveitando o service/schema Zod de criação já existente do
  módulo correspondente); permissão `manage_imports` (owner/admin) no seed; `CustomersModule`,
  `PurchasingModule`, `ExpensesModule`, `PayablesModule`, `ReceivablesModule` passaram a
  exportar seus services (não exportavam antes, precisavam ser injetáveis no módulo de
  imports); correção de 4 erros de lint pré-existentes (não introduzidos por este bloco) em
  `prisma.service.ts` (tipagem do Proxy de RLS).
- **Motivo:** próximo item do roadmap de negócio (Fase 6) depois de fechar os cadastros-base,
  RLS e auditoria/idempotência ampliada.
- **Decisões de escopo tomadas com o usuário:** processamento síncrono (sem BullMQ/Redis, que
  nunca foi implementado apesar de decidido no stack da Fase 0); escopo de entidades limitado a
  cadastros + saldos em aberto (compras/vendas históricas ficam de fora, já opcionais na BR);
  só CSV (sem XLSX). Simplificações adicionais documentadas no README: sem UI de mapeamento de
  colunas livre (cabeçalho fixo por modelo baixável), casamento de duplicidade exato (sem fuzzy
  matching), reversão soft (nunca hard-delete, consistente com TA-DATA-001).
- **Detalhe técnico relevante:** cada linha da confirmação roda dentro de um `SAVEPOINT` da
  transação por-requisição (RLS/`TenantTransactionInterceptor`) — sem isso, um erro de banco
  numa linha abortaria a transação inteira do Postgres e reprovaria silenciosamente todas as
  linhas seguintes, violando a exigência de erro isolado por linha (RN 10.19.3).
- **Validação:** `pnpm test` (12 suítes, 44 testes, incluindo 13 novos testes unitários de
  imports), `pnpm test:integration` (14 suítes, 79 testes, incluindo 10 novos cobrindo preview→
  confirm, duplicidade de produto, estoque inicial, idempotência, reconciliação, revert,
  permissão e isolamento multiempresa), `pnpm test:tenant` (5 suítes, 13 testes), lint e
  `tsc --noEmit` limpos.
- **Pendências / retomada:** exportação (BR §10.20) não implementada; sem tela no web ainda
  (API-first, como em todas as fases anteriores); BullMQ/Redis continua pendente para volumes
  maiores; compras/vendas históricas via import ficam para um bloco futuro se o usuário pedir.
- **Commits:** `45da669` (schema/migration/permissão/exports de módulo/fix de lint),
  `dc1094b` (módulo imports completo), `b012510` (testes de integração), `e5de44e` (docs).

### Bloco 7 — Revisão dos Blocos 1-6 e correção de idempotência financeira

- **Período:** 2026-08-06
- **Status:** concluído
- **Objetivo:** revisar o trabalho registrado nos Blocos 1-6 (feito por outro agente
  enquanto este estava fora) antes de aceitar como base — mesma prática já usada
  neste projeto na revisão da Fase 5.5.
- **Modificado:** `apps/web/src/app/api/finance/[...path]/route.ts` passou a
  repassar o header `Idempotency-Key` da requisição recebida para a API Nest
  (antes era descartado silenciosamente); `apps/web/src/components/inventory/
  stock-adjustment-form.tsx` passou a gerar a `Idempotency-Key` uma vez por
  instância do formulário (`useState(() => crypto.randomUUID())`) em vez de uma
  chave nova a cada tentativa de envio; `globals.css` ganhou regras de cor para
  os status `draft`, `ordered`, `partially_returned`, `returned` e `scheduled`
  em `.status-badge` (e o token `--color-info-50`), que antes renderizavam sem
  cor por não terem regra correspondente.
- **Motivo:** o Bloco 6 registrava que a baixa de contas a receber/pagar reusava
  `Idempotency-Key` em reenvio — verdade no formulário, mas o proxy financeiro
  descartava o header antes de repassar à API, então a proteção contra
  duplicidade não funcionava de ponta a ponta nesse fluxo. O ajuste de estoque
  tinha o mesmo problema de raiz (chave nova a cada envio), embora não fosse uma
  alegação do log. As lacunas de cor eram um resíduo visual (rótulo de texto
  continuava presente, mas sem destaque de cor).
- **Validação:** revisão de código dirigida por área (RLS/prisma.service.ts/
  interceptor de tenant, CRUD de Products/Suppliers/Customers, idempotência
  financeira, Bloco 6 completo) mais execução direta — `pnpm --filter
  @erp-mafa/api test` (9 suítes, 31 testes), `pnpm --filter @erp-mafa/api
  test:integration` com RLS realmente ativo via papel `erp_mafa_app` sem
  `BYPASSRLS` (13 suítes, 69 testes), `pnpm --filter @erp-mafa/web lint` e
  `pnpm --filter @erp-mafa/web build` com Turbopack (sem erro de sandbox neste
  ambiente, confirmando que a estratégia de fontes locais do Bloco 3 resolveu o
  problema).
- **Pendências / retomada:** os Blocos 1-6 estão confirmados corretos e sólidos
  além dos dois problemas de idempotência corrigidos aqui — nenhuma outra
  reversão foi necessária. Débitos já conhecidos (RLS obrigatório — concluído
  no Bloco 4 —, cobertura parcial de auditoria, paginação legada compatível em
  Products/Suppliers/Customers) continuam válidos conforme registrado abaixo.
  Próximo passo: decidir com o usuário qual módulo de negócio ainda não
  implementado (Fase 6 do roadmap original — importação/conciliação) ou qual
  débito técnico atacar em seguida.
- **Commits:** `f06bec6` (fix isolado do proxy financeiro); a correção do
  ajuste de estoque e das cores de status foi incluída dentro do commit
  `8ca6634` do próprio Bloco 6 (arquivos compartilhados).

### Bloco 6 — Interfaces dos fluxos operacionais

- **Período:** 2026-08-05 a 2026-08-06
- **Status:** concluído
- **Objetivo:** tornar os fluxos de estoque, compras, vendas, financeiro e
  indicadores utilizáveis na web, mantendo os efeitos automáticos de cada
  operação visíveis, permissões coerentes e os estados obrigatórios de UI.
- **Modificado:** Estoque passou a exibir saldos derivados, alertas e histórico
  de movimentações; Compras agora usa o wizard Itens → Custos → Confirmar,
  aceita múltiplos itens, calcula o custo final com o rateio de frete e recebe
  todos os itens em uma única operação; Vendas agora usa o wizard Itens → Pagamento → Confirmar,
  preserva os dados ao voltar, mantém o total visível e detalha os efeitos sobre
  estoque e financeiro antes da confirmação. Financeiro foi organizado em seções de configuração, despesas e
  contas em aberto, com estados vazios orientados à próxima ação. Foram incluídos
  `loading.tsx` e `error.tsx` específicos para Financeiro, Início, Compras,
  Vendas e Estoque, reutilizando os componentes compartilhados. A baixa de
  contas a receber/pagar na web agora reutiliza uma `Idempotency-Key` durante
  uma repetição da mesma submissão. As listas de Compras e Vendas traduzem os
  status técnicos para linguagem operacional, preservando texto além da cor.
- **Motivo:** os contratos e operações de backend já existiam, mas a camada web
  precisava comunicar melhor os efeitos automáticos, orientar listas vazias e
  lidar com carregamento/erro por domínio, conforme o Design System.
- **Validação:** `pnpm test` passou (9 suítes, 31 testes); build da API passou;
  integração completa passou (13 suítes, 69 testes); `pnpm test:tenant` passou
  (5 suítes, 13 testes); `pnpm --filter @erp-mafa/web lint` e `git diff --check`
  passaram. O build web permanece configurado em Turbopack, sem webpack, mas
  falha neste ambiente — inclusive fora do sandbox — antes da compilação porque
  o sistema não autoriza criar o processo/vincular porta auxiliar (`Operation not
  permitted`). Não há erro de TypeScript ou lint associado.
- **Pendências / retomada:** nenhuma pendência funcional do escopo do Bloco 6.
  Antes de um deploy, validar `pnpm --filter @erp-mafa/web build` numa máquina
  cujo ambiente permita o processo auxiliar do Turbopack; não trocar para webpack
  como contorno.

### Bloco 5 — Auditoria e idempotência de comandos críticos

- **Período:** 2026-08-05
- **Status:** concluído
- **Objetivo:** ampliar rastreabilidade e impedir repetição de operações que
  alteram caixa, estoque ou estados financeiros.
- **Modificado:** auditoria transacional adicionada a recebimentos, pagamentos,
  cancelamentos de contas e transferências. `Idempotency-Key` passou a ser aceito
  em pagamentos de contas a receber/pagar e transferências; OpenAPI e dicionário
  de dados foram atualizados.
- **Validação:** build da API e integração completa passaram (13 suítes, 69 testes).
  A suíte financeira cobre replay de pagamento de conta a receber, conta a pagar
  e transferência com a mesma chave, verificando que a resposta é preservada.
- **Pendências / retomada:** expandir auditoria para identidade/configurações e
  demais ações de cadastro em um bloco futuro, conforme priorização de produto.

### Bloco 4 — RLS e isolamento multiempresa no banco

- **Período:** 2026-08-05
- **Status:** concluído
- **Objetivo:** cumprir `TA-DATA-005` com uma segunda camada de isolamento no
  PostgreSQL, sem substituir os filtros e autorizações existentes na aplicação.
- **Modificado:** adicionadas migrations de RLS para todas as tabelas com
  `company_id`, exceto entidades de identidade necessárias antes de haver tenant
  ativo (`memberships`, `invitations` e `refresh_tokens`). O papel de runtime
  `erp_mafa_app` não tem `BYPASSRLS`; `DATABASE_URL` passou a usar esse papel e
  `DIRECT_URL` ficou reservado a migrations/administração. A API agora abre uma
  transação por requisição autenticada, configura `app.current_company_id` com
  `SET LOCAL` e roteia os acessos Prisma para o cliente transacional através de
  `AsyncLocalStorage`. Idempotência foi ajustada para não abortar essa transação
  ao encontrar chave duplicada. O runbook ganhou instruções de deploy e
  diagnóstico de RLS.
- **Motivo:** filtros por `company_id` no código não protegem contra uma query
  futura sem filtro. RLS bloqueia leitura e escrita fora da empresa ativa mesmo
  nesse caso, desde que a API não use uma credencial administrativa.
- **Validação:** `pnpm --filter @erp-mafa/api build` passou;
  `pnpm --filter @erp-mafa/api test:integration` passou (13 suítes, 69 testes);
  `pnpm test:tenant` passou (5 suítes, 13 testes); `git diff --check` passou.
  O novo teste `rls-database-enforcement.integration-spec.ts` prova que uma
  consulta sem contexto não vê linhas e que contexto da empresa B não acessa
  linhas da empresa A, mesmo com filtro explícito.
- **Pendências / retomada:** em cada ambiente de deploy, provisionar a senha
  própria de `erp_mafa_app`, configurar `DATABASE_URL` para ela e manter
  `DIRECT_URL` restrita ao processo de migration. Nunca executar a API com a
  URL administrativa.

### Bloco 3 — Build reproduzível e fundação visual por tokens

- **Período:** 2026-08-05
- **Status:** concluído
- **Objetivo:** manter Turbopack, eliminar a dependência de rede que quebrava o
  build e reforçar o uso dos tokens na fundação visual compartilhada.
- **Modificado:** Inter (400/600/700) e JetBrains Mono (400/600) foram
  versionadas em `apps/web/src/app/fonts/`, com licenças e origem documentadas.
  `layout.tsx` passou de `next/font/google` para `next/font/local`; o pacote web
  é explicitamente ESM para eliminar o aviso do Tailwind config. `globals.css`
  passou a usar a variável de fonte local, tokens para sombra/erro e cor de
  navegação, e o breakpoint mobile configurado no Tailwind.
- **Motivo:** o build web falhava em ambiente sem rede ao buscar fontes externas.
  Além disso, havia cores e sombras soltas na camada global, contrariando a
  regra de que valores visuais devem vir de `tokens.json`.
- **Validação:** `pnpm --filter @erp-mafa/web build` passou com Next.js 16.3 e
  Turbopack; `pnpm --filter @erp-mafa/web lint` passou; `pnpm test` passou
  (9 suítes, 31 testes); `git diff --check` passou.
- **Pendências / retomada:** a base visual está apta para as próximas telas.
  Não retornar a `next/font/google` ou webpack sem nova decisão documentada.

### Bloco 2 — Padrão reutilizável de listagens

- **Período:** 2026-08-05
- **Status:** concluído
- **Objetivo:** consolidar busca, tabela/lista responsiva, paginação e os cinco
  estados obrigatórios de interface nas listagens de Produtos, Clientes e
  Fornecedores.
- **Modificado:** criado o conjunto compartilhado em
  `apps/web/src/components/listings/`, com componentes de busca, tabela,
  paginação, estado vazio, skeleton e erro acionável. As três páginas passaram
  a consumi-lo; receberam limites de carregamento e de erro próprios. A tabela
  continua usando a transformação existente em cards empilhados no mobile.
- **Motivo:** eliminar duplicação entre as três listagens, garantir os estados
  previstos em DS-TABLE-001/003/004 e reduzir o risco de novas telas divergirem
  dos tokens do Tailwind. O novo componente usa classes mapeadas pelos tokens,
  sem introduzir cores, medidas ou sombras soltas.
- **Validação:** `pnpm --filter @erp-mafa/web lint` passou;
  `pnpm --filter @erp-mafa/api build` passou; `git diff --check` passou. Não
  houve alteração de comportamento na API; permanecem válidas as suítes do
  Bloco 1.
- **Pendências / retomada:** o componente é a base para as próximas listagens.
  O build web completo continua pendente da estratégia de fontes do Bloco 3.

### Bloco 1 — CRUD de Produtos, Clientes e Fornecedores

- **Período:** 2026-08-05
- **Status:** concluído
- **Objetivo:** finalizar Produtos, Clientes e Fornecedores com criação, listagem,
  busca, edição e desativação, sem violar isolamento multiempresa, permissões ou
  regras de negócio.
- **Modificado:** foram preservadas e concluídas as mudanças locais preexistentes
  nos módulos de catálogo, clientes e fornecedores, rotas web, OpenAPI, dicionário
  de dados e teste de integração. Os três cadastros agora têm edição, inativação,
  reativação, busca e paginação. Produtos também registram histórico de preço com
  motivo e auditoria. Os formulários de clientes incluem Instagram/data de nascimento;
  os de fornecedores, documento/pessoa de contato.
- **Motivo:** fechar os cadastros-base ponta a ponta e corrigir duas divergências
  encontradas na revisão: custo não pode ser digitado na reprecificação ou criação
  (`DS-FORM-004`) e os campos já existentes nos cadastros precisavam estar acessíveis
  na interface.
- **Validação:** `pnpm test` passou (9 suítes, 31 testes);
  `pnpm --filter @erp-mafa/api build` passou;
  `pnpm --filter @erp-mafa/web lint` passou;
  `pnpm test:tenant` passou (5 suítes, 13 testes);
  `pnpm --filter @erp-mafa/api test:integration` passou (12 suítes, 68 testes).
  A suíte inclui atualização, reativação, busca/paginação, reprecificação/auditoria
  e tentativas de acesso entre empresas.
- **Pendências / retomada:** não há alteração de schema/migration neste bloco.
  O build web em Turbopack segue dependente da obtenção de fontes do Google no
  ambiente e será tornado reproduzível no Bloco 3, sem retorno ao webpack. O próximo
  passo é o Bloco 2: extrair e aplicar o padrão reutilizável de listagens.

## Débitos técnicos conhecidos que não devem ser esquecidos

*(Atualizado no Bloco 8 — os itens de RLS/auditoria/build listados nas versões anteriores
deste documento foram concluídos nos Blocos 3, 4, 5 e 7, e removidos daqui. Ver README.md,
seção "Débito técnico conhecido", para a lista completa e sempre mais atual — este bloco só
resume o que é relevante para quem for continuar o trabalho.)*

- **Auditoria cobre só uma parte dos eventos de BR §10.23**: além dos eventos anteriores,
  cobre configurações/equipe, inventário, devolução e estorno de compra. Ainda faltam
  login, algumas edições cadastrais/financeiras, mudança de vencimento, exportação e estornos
  excepcionais de caixa. Consulta já existe (`GET /audit`, permissão `view_audit`).
- **Edição em Financeiro não implementada** (contas, formas de pagamento,
  despesas e vencimentos). O Bloco 22 concluiu criação, consulta, baixas,
  cancelamentos aplicáveis, transferências e inativação; alteração auditada de
  dados existentes ainda depende de contrato. Estoque/Compras/Vendas são
  imutáveis por design (corrigir é lançar ajuste/estorno novo, nunca editar),
  então não entram nesse débito.
- **Paginação/busca só em Produtos, Clientes e Fornecedores.** `GET` desses três cadastros
  aceita array completo sem `page` por compatibilidade temporária com os seletores usados em
  Compras/Vendas/Estoque — remover esse modo legado exige revisar esses três consumidores
  juntos, não isoladamente. Contas a receber/pagar receberam paginação local no
  Bloco 22; Compras, Vendas, Estoque, Despesas e Fluxo de caixa ainda não possuem
  paginação de API (mitigado por filtros e paginação local onde existe).
- **Sem testes automatizados no `apps/web`** — nenhum framework de teste (vitest/playwright)
  configurado; toda a cobertura de teste do projeto está em `apps/api`.
- **Fase 6 (Imports, Blocos 8 e 21) cobre cadastros + saldos em aberto**:
  compras/vendas históricas ficam de fora (já opcionais na BR); não há mapeamento
  livre de colunas (cabeçalho fixo); o casamento de duplicidade de produto é
  exato, sem fuzzy matching; o processamento continua síncrono, sem fila
  (BullMQ/Redis previsto desde o stack inicial, nunca implementado); exportação
  (BR §10.20) não foi implementada. A interface Web operacional foi concluída no
  Bloco 21.
