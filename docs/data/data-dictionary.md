# Dicionário de dados

> Este arquivo deve ser completado com o schema final (todas as ~45 entidades da seção 17 do
> Documento de Negócio / seção 6 de docs/architecture/overview.md) conforme cada módulo for
> implementado. O DDL ilustrativo inicial (núcleo de vendas e estoque) está em
> docs/architecture/overview.md, seção 7.2.

## Como manter este arquivo
- Toda migration do Prisma que criar ou alterar uma tabela deve atualizar a entrada
  correspondente aqui (nome da tabela, colunas, tipos, constraints, índices).
- Toda tabela operacional segue a regra TA-DATA-001 (campos de auditoria + `company_id`
  obrigatórios) — não repetir isso em cada entrada, só referenciar a regra.

## Módulos já documentados no nível conceitual (aguardando DDL completo)
- [x] Identity / Tenancy — schema + auth/RBAC implementados, ver abaixo
      (migrations `20260804140629_init`, `20260804143518_add_refresh_token`)
- [x] Catalog — schema + CRUD básico implementados, ver abaixo
      (migrations `20260804140629_init`, `20260804175603_add_inventory_purchasing` — `min_stock`)
- [x] Inventory — saldo/movimentação/ajuste implementados, ver abaixo
      (migration `20260804175603_add_inventory_purchasing`). Inventário físico (contagem,
      §10.8) ainda não implementado — decisão explícita, não bloqueia Sales.
- [x] Purchasing — compras/recebimento implementados, ver abaixo
      (migration `20260804175603_add_inventory_purchasing`). Cancelar uma compra já recebida
      (estorno, RN 10.6.6) ainda não implementado — `cancel()` só funciona em `draft`/`ordered`.
- [x] Sales — só venda à vista implementada, ver abaixo
      (migration `20260804183648_add_sales_customers_payments`). Venda a prazo/parcelamento
      automática gerando `Receivable` ainda não existe — decisão explícita da Fase 4, fica pra
      uma etapa futura que reabra o Sales.
- [x] Customers — CRUD básico implementado, ver abaixo (mesma migration).
- [x] Payments — cadastro de formas de pagamento (com taxa e conta financeira de destino desde
      a Fase 4), ver abaixo.
- [x] Financeiro (FinancialAccount, CashFlow, Receivables, Payables, Expenses) — ver abaixo
      (migration `20260804190647_add_finance`). Compra recebida gerando `Payable` automática
      ainda não existe — decisão explícita, fica pra uma etapa futura que reabra o Purchasing.
- [x] Reporting (Dashboard, relatórios, DRE gerencial) — Fase 5, **sem tabela nova** — só
      agregação de leitura sobre as tabelas já existentes (Sale/SaleItem/Expense/Receivable/
      Payable/FinancialTransaction/StockBalance). Exportação (CSV/XLSX) e os relatórios listados
      como "futuro" em §10.18 do Documento de Negócio (curva ABC, giro de estoque etc.) não
      implementados — decisão explícita.
- [ ] Suppliers — ver seção Purchasing (já implementado)
- [ ] Notifications — ainda não implementado
- [x] Audit — trilha append-only + `GET /audit` consultável (view_audit); cobertura parcial de
      eventos, ver `audit_logs` abaixo.
- [x] Imports — preview/confirm/revert (Fase 6); ver `import_jobs`/`import_rows` abaixo.
      Compras/vendas históricas e exportação (CSV/XLSX) ficam de fora desta rodada.

---

## Identity / Tenancy

Fonte: `apps/api/prisma/schema.prisma`, migrations `20260804140629_init` e
`20260806192214_add_company_settings`.

### `companies`
Raiz do tenant — não possui `company_id` (é a própria empresa). Não segue TA-DATA-001
por definição (ver comentário no schema.prisma).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| name | text | |
| document | text? | |
| segment | text? | |
| plan | text? | |
| brand_accent_color | text | default `#C49A28` — token `--brand-accent` (design-system §4.3) |
| email / phone | text? | contato operacional da empresa |
| currency | text | default `BRL`; fica bloqueada após o início das operações |
| timezone | text | default `America/Sao_Paulo` |
| operation_start_date | date? | data civil de início da operação |
| allow_negative_stock | boolean | default `false` |
| allocation_method | text | `proportional_value` ou `proportional_quantity` |
| default_min_stock | numeric(14,3)? | política prospectiva para novos produtos |
| discount_limit | numeric(5,2)? | percentual máximo configurado pela empresa |
| publish_olfactory_references | boolean | default `false`. Fase 2, PR-F (ADR-0019, item 6): libera as referências a marcas de terceiros das fichas aprovadas no canal. Começa desligada até a validação jurídica; muda só por `PATCH /integrations/settings` (`manage_integrations`, só o proprietário), com auditoria `company.channel_settings_updated`. Migration `20261209120000_channel_reference_release` |
| delivery_min_days / delivery_max_days | integer | default 5 e 10; `CHECK` mínimo ≥ 1 e máximo ≥ mínimo. Fase 3, PR-B (ADR-0011): prazo informado ao cliente, em dias úteis após a confirmação do pagamento. Sai no canal pela consulta de CEP. Migration `20261210120000_delivery_settings` |
| logistics_cost_estimate | numeric(14,2) | default 0; `CHECK` ≥ 0. Fase 3, PR-B (ADR-0011, D20): custo logístico estimado por pedido (transporte e embalagem). Só entra na margem do preço do site, nunca sai no canal. A migration grava R$ 15,00 nas empresas existentes (decisão do proprietário, 08/12/2026) |
| site_reservation_minutes | integer | default 30; `CHECK` 5 a 1440. Fase 3, PR-D (ADR-0022, item 3; D13): validade da reserva do pedido do site não pago. Migration `20261212120000_site_channel_reservations` |
| site_max_per_order | integer | default 3; `CHECK` 1 a 99. Fase 3, PR-D (D14): limite de unidades por variação em cada pedido do site; sai no canal como `maxPerOrder` |
| online_order_last_number | integer | default 1000. Fase 3, PR-F (D16): último número de pedido online; o próximo sai de `UPDATE ... RETURNING` na mesma transação do pedido, que trava a linha da empresa. O primeiro pedido é 1001. Migration `20261214120000_online_orders` |
| status | enum(active, inactive) | |
| created_at / updated_at / deleted_at | timestamptz | |

### `delivery_areas`
Fase 3, PR-B (ADR-0011, D15): área atendida por faixas de CEP. CEP fora de todas as faixas não
fecha pedido no site. Migration `20261210120000_delivery_settings`, que grava as 7 cidades do
ABC (faixas dos Correios) nas empresas existentes; empresa nova começa sem faixa.

| Coluna | Tipo | Regras |
| --- | --- | --- |
| id | uuid | PK |
| company_id | uuid | FK `companies`; RLS com `FORCE` |
| city | text | |
| state | char(2) | `CHECK` duas letras maiúsculas |
| cep_start / cep_end | char(8) | `CHECK` 8 dígitos e início ≤ fim. Faixas da mesma empresa não se sobrepõem (validado na API) |
| created_at / created_by | timestamptz / uuid | |

Índice: `(company_id, cep_start)`. A lista é trocada por inteiro a cada gravação, com auditoria
`company.delivery_settings_updated` (antes e depois, incluindo prazo e custo).

**API:** `GET /delivery/settings` (`view_company_settings`) e `PUT /delivery/settings`
(`manage_company_settings`), com prazo, custo (texto decimal) e faixas. Canal:
`GET /storefront/delivery/check?cep=` (escopo `catalog:read`) devolve só `cep`, `served`,
`city`, `state` e o prazo; CEP inválido dá 400 `INVALID_CEP`.

### `users`
Entidade global (exceção documentada em TA-DATA-003 — login por e-mail é global). Não tem
`company_id`; o vínculo com empresa(s) é feito por `memberships`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| name | text | |
| email | text UNIQUE (global) | |
| password_hash | text | |
| status | enum(active, invited, blocked) | |
| created_at / updated_at / deleted_at | timestamptz | |

### `roles`
Catálogo global dos papéis do sistema (Documento de Negócio, seção 9). Permissões
personalizadas por empresa são extensão futura (Design System, seção 6.3) — não implementada
ainda, por isso a tabela não é company-scoped no MVP.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| name | enum(owner, admin, sales, inventory, finance, viewer) UNIQUE | |
| permissions | text[] | |
| created_at / updated_at | timestamptz | |

### `memberships`
Vincula `users` a `companies` com um `roles` — regra TA-DATA-001 completa (tabela operacional).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| user_id | uuid FK → users | |
| role_id | uuid FK → roles | |
| status | enum(active, invited, removed) | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Constraints: `UNIQUE(company_id, user_id)` · índice `(company_id, status)` (TA-DATA-002).

### `invitations`

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| email | text | |
| role_id | uuid FK → roles | |
| token | text UNIQUE | identificador técnico do convite, não é unicidade de negócio |
| expires_at | timestamptz | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, email)` (TA-DATA-002).

### `refresh_tokens`
Fonte: migration `20260804143518_add_refresh_token`. Sessão de refresh token (§9.1: access
curto ~15min + refresh rotativo revogável). Global como `users` (TA-DATA-003) — a empresa da
sessão é um dado da própria sessão, não faz da tabela "operacional" no sentido de TA-DATA-001
(por isso não segue o conjunto completo de campos de auditoria — sem `updated_at`/`deleted_at`,
já que o ciclo de vida é criar → revogar, nunca editar).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → users | |
| company_id | uuid FK → companies | empresa escopada nesta sessão |
| token_hash | text UNIQUE | SHA-256 do token bruto (nunca o token em claro) |
| expires_at | timestamptz | |
| revoked_at | timestamptz? | setado no logout ou na rotação (refresh) |
| created_at | timestamptz | |

Índice: `(user_id)`.

---

## Audit

### `audit_logs`
Trilha append-only para operações sensíveis. Não há atualização ou exclusão exposta pela
aplicação; o registro é criado na mesma transação do evento de origem.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | escopo obrigatório do tenant |
| user_id | uuid? FK → users | ator; pode ser nulo para automações futuras |
| action | text | evento estável, ex.: `stock.adjusted` |
| entity_type / entity_id | text / uuid? | alvo da operação |
| before_data / after_data | jsonb? | estado relevante, sem senhas ou tokens |
| reason | text? | obrigatório quando a regra da ação exigir motivo |
| origin | text | `api` por padrão; preparado para automação/importação |
| created_at | timestamptz | |

Índices: `(company_id, created_at)` e `(company_id, entity_type, entity_id)`.

**Consulta**: `GET /audit` (permissão `view_audit`, exclusiva do papel `owner` — BR §9.1/§10.23
regra 4), filtros opcionais `entityType`/`entityId`/`action`/`from`/`to`/`limit` (máx. 200,
padrão 50), mais recentes primeiro. Escrita cobre `stock.adjusted`, `purchase.received`,
`purchase.draft_updated`, `purchase.cancelled`, `sale.confirmed`, `sale.draft_updated`, `sale.cancelled`, `product.repriced`, `receivable.paid`, `receivable.cancelled`,
`payable.paid`, `payable.cancelled` e `transfer.created` — cobertura completa
(login, mudança de permissão, cancelamentos de outros domínios, alteração de preço etc.) é débito documentado, não
implementado ainda.

## Idempotência

### `idempotency_records`
Chaves persistidas por empresa e operação para impedir que uma repetição de comando crítico
gere um segundo efeito de estoque ou caixa. Após conclusão, a resposta original é devolvida.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | isola a chave por tenant |
| operation | text | comando e recurso, ex.: `sales.confirm:{id}` |
| idempotency_key | text | valor do cabeçalho HTTP |
| response | jsonb? | resposta concluída; nula enquanto processa |
| created_at / completed_at | timestamptz | ciclo técnico do comando |

Constraints: `UNIQUE(company_id, operation, idempotency_key)` · índice `(company_id, completed_at)`.

Cabeçalho opcional `Idempotency-Key` (TA-API-002) aceito hoje em `POST /inventory/adjustments`,
`POST /purchasing/purchases/:id/receive`, `POST /sales/:id/confirm`,
`POST /receivables/:id/pay`, `POST /payables/:id/pay`,
`POST /cash-flow/transfers`, `POST /imports/:entityType/confirm` e `POST /imports/:id/revert`.

## Imports

Migração das planilhas da MAFA Store (BR §10.19, Fase 6). Escopo desta rodada: produtos (com
alias), estoque inicial, clientes, fornecedores, despesas, contas a pagar/receber — compras e
vendas históricas ficam de fora (já marcadas como opcionais na própria BR). Só CSV, cabeçalho
fixo por tipo (sem UI de mapeamento de colunas livre), processamento síncrono (sem fila
BullMQ/Redis — débito documentado no README para quando o volume justificar).

### `import_jobs`
Uma linha por confirmação de importação (não por dry-run — preview nunca persiste nada).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| entity_type | enum(product, initial_stock, customer, supplier, expense, payable, receivable) | |
| status | enum(completed, reverted) | |
| file_name | text? | |
| total_rows / created_count / updated_count / skipped_count / rejected_count | integer | contagens do relatório (RN 10.19, critério de aceite) |
| expected_total | numeric(14,2)? | total informado pelo usuário a partir da planilha original (BR §34.8) |
| reconciled_total | numeric(14,2)? | soma das linhas efetivamente criadas — só para tipos com `amountOf()` (despesas, contas a pagar/receber) |
| created_at / created_by | — | quem importou e quando (RN 10.19.6) |
| reverted_at / reverted_by | timestamptz? / uuid? | preenchidos só quando revertida |

Índice: `(company_id, entity_type, created_at)`. `divergence` (reconciled_total - expected_total)
é calculado na leitura, não persistido.

### `import_rows`
Nunca apaga — TA-DATA-001. Uma linha por linha da planilha confirmada, inclusive as rejeitadas
(RN 10.19.2/10.19.3: nenhuma linha inválida entra silenciosamente, erro fica registrado por
linha/coluna).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| import_job_id | uuid FK → import_jobs | |
| company_id | uuid FK → companies | |
| row_number | integer | linha 1 é o cabeçalho — dados começam em 2 |
| raw_data | jsonb | células originais da linha (usadas também para reverter estoque inicial) |
| status | enum(created, updated, skipped, rejected) | `updated` só ocorre em alias registrado num produto existente (RN-IMP-002) |
| errors | jsonb? | `{coluna: mensagem}` |
| result_entity_type / result_entity_id | text? / uuid? | entidade afetada por esta linha, quando houver |
| duplicate_action | enum(use_existing, create_new, register_alias, ignore)? | RN-IMP-002, só quando o preview apontou duplicidade |

Índice: `(import_job_id, row_number)`.

**Casamento de duplicidade de produto** (RN-IMP-001/002): SKU exato → `matchedBy: sku`; nome
exato (case-insensitive) ou já presente em `products.aliases` → `matchedBy: name`/`alias`. Sem
fuzzy matching (Levenshtein etc.) nesta rodada. `register_alias` adiciona o nome da planilha ao
array `aliases` do produto existente, nunca cria um produto novo.

**Estoque inicial** (RN 10.19.8): nunca escreve saldo direto — reaproveita
`ProductsService.appendCostHistory()` (mesma peça usada no recebimento de compra) para fixar o
custo e `InventoryService.adjustStock()` para lançar a movimentação de entrada.

**Reversão** (BR §34.8: "reversível antes do aceite final"): soft, nunca apaga — inativa as
entidades com `status: created` (produto/cliente/fornecedor via `deactivate()`, despesa/conta via
`cancel()`) e lança um ajuste de estoque compensatório negativo para linhas de estoque inicial.
Linhas `updated` (alias registrado) não são desfeitas automaticamente — o produto já existia
antes do import. Só permitida uma vez por `ImportJob` (`status` vira `reverted`).

**Isolamento por linha na confirmação**: cada linha roda dentro de um `SAVEPOINT` da transação
por-requisição (RLS/`TenantTransactionInterceptor`) — sem isso, um erro de banco numa linha
abortaria a transação inteira do Postgres e reprovaria silenciosamente todas as linhas
seguintes, violando RN 10.19.3.

## Catalog

### `categories`, `brands`
Estrutura idêntica: `id`, `company_id`, `name`, `status` (active/inactive), campos de
auditoria TA-DATA-001. `UNIQUE(company_id, name)` · índice `(company_id, status)`.

### `tags`
`id`, `company_id`, `name`, campos de auditoria TA-DATA-001. `UNIQUE(company_id, name)` ·
índice `(company_id)`.

### `products`

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sku | text | |
| name | text | |
| category_id | uuid? FK → categories | |
| brand_id | uuid? FK → brands | |
| unit | text | unidade de medida |
| status | enum(active, inactive) | |
| aliases | text[] | RN-IMP-001 |
| min_stock | numeric(14,3)? | estoque mínimo (§10.3) — alimenta o alerta de estoque baixo do Inventory (RN 10.7.8); adicionado na migration `20260804175603_add_inventory_purchasing` |
| image_url | text? | foto principal (§10.3 "imagem"); desde o PR-C da Fase 2 é sempre a primeira de `product_images` (mantida pelo serviço para compatibilidade) — URL pública no Vercel Blob (ADR-0003) ou `/uploads/` no ambiente local; o arquivo nunca fica no banco |
| slug | text? | endereço do produto no site (Fase 2, PR-C, migration `20261207150000_product_content_images_listings`); CHECK `products_slug_format` (`^[a-z0-9]+(-[a-z0-9]+)*$`); `UNIQUE(company_id, slug)` |
| short_description | text? | até 300 caracteres; exigida para publicar no site |
| long_description | text? | até 5000 caracteres |
| gender | enum(masculino, feminino, compartilhavel)? | ADR-0019 |
| arabic_name | text? | nome em árabe (exibido da direita para a esquerda) |
| fragrance_line_id | uuid? FK → fragrance_lines | linha da fragrância |
| kit_mode | enum(assembled, on_demand)? | kit (BR §10.3, regras 11–13): `null` = produto comum; `assembled` = "montado antes" (estoque próprio, montar/desmontar); `on_demand` = "montado na hora" (sem estoque próprio, a venda baixa as peças) — migration `20261116204001_kits_and_gifts` |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Constraints: `UNIQUE(company_id, sku)` · índice `(company_id, status)` · `UNIQUE(company_id, slug)`.

**API**: `PATCH /catalog/products/:id` edita campos cadastrais (nunca preço/custo — ver
`product_prices` abaixo); `PATCH /:id/reactivate` (BR US-PROD-002) espelha `/:id/deactivate`;
`GET /catalog/products` aceita `q`/`page`/`pageSize` opcionais — sem `page` devolve o array
completo de sempre (retrocompatível com os seletores de produto em Compras/Vendas/Estoque), com
`page` devolve `{items,total,page,pageSize}`.

### `product_variants`

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_id | uuid FK → products | |
| sku_variant | text | |
| barcode | text? | código de barras (EAN/UPC) ou conteúdo do QR da variação — BR §10.3; opcional |
| attributes | jsonb | ex.: tamanho/volume |
| type | enum `variant_type`? | Fase 2 (ADR-0019, D4): `frasco`, `decant`, `splash`, `spray`, `locao`. Nulo só na variação implícita de produto antigo |
| volume_ml | numeric(10,2)? | volume em ml; `CHECK (volume_ml > 0)`. Sempre junto com `type` (validado no serviço) |
| status | enum `variant_status` | `active` (padrão) ou `inactive`. Inativa sai de venda, compra e kit; nunca é apagada |
| accepts_backorder | boolean | default `false`. Fase 3, PR-D (ADR-0022, item 4): sem unidade livre, o site oferece por encomenda (`on_order`) em vez de indisponível. Muda no `PATCH .../variants/:variantId` |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Constraints: `UNIQUE(company_id, sku_variant)` · `UNIQUE(company_id, barcode)` (NULL não conflita — produto sem código é permitido; BR §10.3 regra 2) · índice `(company_id, product_id)`.

**Fase 2 (ADR-0009, ADR-0019)**: cada variação tem SKU, código de barras, preço, custo médio e
estoque próprios. Uma variação sem tipo precisa ganhar tipo e volume antes de o produto receber
outra. Kit não tem variações. A última variação ativa não pode ser inativada (inative o produto).
**API** (`manage_catalog`): `POST /catalog/products/:productId/variants`,
`PATCH .../variants/:variantId`, `PATCH .../:variantId/deactivate` e `/reactivate`,
`DELETE .../:variantId/site-price`. Auditoria: `product_variant.created`, `.updated`,
`.deactivated`, `.reactivated`, `.site_price_cleared`.

### `product_prices`
Histórico append-only (RN-PRC-003) — cada alteração de preço insere uma nova linha, nunca
sobrescreve a anterior.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_id | uuid FK → products | |
| product_variant_id | uuid? FK → product_variants | variação do preço. A migration `20261207120000_variants_and_price_channel` preencheu as linhas antigas com a única variação do produto |
| channel | enum `price_channel`? | Fase 2 (ADR-0018, D1): nulo = preço da loja (vale também para o site); `site` = preço próprio do site. O custo vem sempre do preço da loja |
| cost_price | numeric(14,4) | **calculado, nunca editável direto** (DS-FORM-004) — TA-DOMAIN-001 |
| sale_price | numeric(14,2) | TA-DOMAIN-001 |
| margin | numeric(7,4)? | TA-DOMAIN-001 |
| effective_from | timestamptz | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índices: `(company_id, product_id, effective_from)` · `(company_id, product_variant_id, effective_from)`.

O preço vigente de uma variação é a linha mais recente com `channel` nulo e `deleted_at` nulo; o
custo médio (D3) é calculado por variação. Tirar o preço do site faz soft delete das linhas
`channel = 'site'`, e o site volta a usar o preço da loja.

**API**: `POST /catalog/products/:id/reprice` (BR §10.3 regras 8-9) é a única forma de mudar
`sale_price` — insere uma nova linha aqui (nunca edita a existente) e grava um
`audit_logs` com `action: 'product.repriced'` e o `reason` informado. Na Fase 2 aceita
`productVariantId` (obrigatório quando o produto tem mais de uma variação, erro
`VARIANT_REQUIRED`) e `channel: 'site'`. `cost_price` é
calculado por recebimentos/ajustes autorizados, nunca digitado nesse comando (DS-FORM-004).

### `product_promotions`
Fase 3, PR-C (ADR-0018, itens 2 e 3): promoção do site por variação, com início e fim.
Migration `20261211120000_product_promotions`. Nesta fase `channel` é sempre `site` (a API não
aceita outro); promoção na loja fica para depois.

| Coluna | Tipo | Regras |
| --- | --- | --- |
| id | uuid | PK |
| company_id | uuid | FK `companies`; RLS com `FORCE` |
| product_variant_id | uuid | FK `product_variants` |
| channel | enum `price_channel` | `site` |
| promo_price | numeric(14,2) | `CHECK` > 0 (TA-DOMAIN-001) |
| starts_at / ends_at | timestamptz | `CHECK` fim > início. A API recusa início mais de 5 minutos no passado (`PROMOTION_IN_PAST`) |
| reason | text? | até 500 caracteres |
| created_at / created_by | timestamptz / uuid | |
| cancelled_at / cancelled_by | timestamptz? / uuid? | cancelar nunca apaga (regra de integridade nº 9) |
| start_notified_at / end_notified_at | timestamp? | Fase 3, PR-H: início e fim já avisados ao site (`catalog.updated`); promoção que começa na criação já nasce avisada |

Índice: `(company_id, product_variant_id, starts_at)`. Promoções da mesma variação não se
sobrepõem (validado na API com trava da variação, erro 409 `PROMOTION_OVERLAP`). Para mudar uma
promoção, cancela e cria outra.

**Preço final do site** (`PromotionsService.finalSitePrices`): o preço do site vigente (linha
`site`, senão a da loja); com promoção ativa, o preço da promoção. O **preço de referência**
("de") é o menor preço do site praticado nos 30 dias antes do início, contando promoções
anteriores; só sai se houver 30 dias de histórico e se for maior que o preço da promoção.

**API:** `GET /catalog/products/:id/promotions` (`view_catalog`), com `referencePrice` e
`status` (`agendada`, `ativa`, `encerrada`, `cancelada`); `POST /catalog/products/:id/promotions`
e `POST /catalog/products/:id/promotions/:promotionId/cancel` (`manage_catalog`), com auditoria
`product_promotion.created` e `product_promotion.cancelled`. Cancelar promoção encerrada ou já
cancelada dá 409 `PROMOTION_CLOSED`. Canal: cada variação do catálogo sai com `price` já final,
`referencePrice` e `promotionEndsAt` (nulos sem promoção).

### `product_kit_components`
Composição do kit (BR §10.3, regra 11) — migration `20261116204001_kits_and_gifts`. Trocar a
composição inativa as linhas atuais (`deleted_at`) e cria novas; o que foi vendido fica
congelado em `sale_items.kit_components`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | RLS `tenant_isolation` |
| kit_product_id | uuid FK → products | o kit |
| component_variant_id | uuid FK → product_variants | a peça — nunca outro kit nem o próprio kit (validado no serviço) |
| quantity | numeric(14,3) | quantas por kit |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, kit_product_id)`.

**API**: `GET /kits/:productId` (view_catalog) devolve peças, custo e preço avulso, economia,
estoque do kit e quantos dá para montar; `PUT /kits/:productId` (manage_catalog) define modo e
composição (`mode: null` deixa de ser kit; kit pronto em estoque não muda de modo — `KIT_HAS_STOCK`).

### `kit_assemblies`
Montagem/desmontagem de kit "montado antes" (BR §10.3, regras 12–13). Append-only, como
`stock_movements`; é a origem (`origin_type = kit_assembly`) das movimentações do kit e das peças.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | RLS `tenant_isolation` |
| kit_product_id | uuid FK → products | |
| type | enum(assemble, disassemble) | |
| quantity | numeric(14,3) | kits montados/desmontados |
| unit_cost | numeric(14,4) | montagem: soma dos custos das peças no momento (entra no custo médio do kit); desmontagem: custo atual do kit |
| created_at / created_by | — | sem `updated_at`/`deleted_at` — imutável |

Índice: `(company_id, kit_product_id)`.

**API**: `POST /kits/:productId/assemble` e `/disassemble` (adjust_stock, com
`Idempotency-Key`), corpo `{ quantity }` inteiro. Montar baixa as peças (`out`) e dá entrada no
kit (`in`, recalcula o custo médio do kit); desmontar faz o inverso, devolvendo as peças ao
custo atual delas.

### `fragrance_lines`
Linhas de fragrância (ex.: "Linha Asad"), por empresa. Fase 2, PR-C.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| name | text | único por empresa; a API recusa duplicata ignorando maiúsculas (`FRAGRANCE_LINE_IN_USE`) |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Constraints: `UNIQUE(company_id, name)`. RLS `tenant_isolation`.

**API**: `GET /catalog/fragrance-lines` (`view_catalog`, com a contagem de produtos) e
`POST /catalog/fragrance-lines` (`manage_catalog`). Auditoria `fragrance_line.created`.

### `product_images`
Fotos do produto com papel e ordem (ADR-0009, item 2). Fase 2, PR-C. A migration copiou
`products.image_url` existente como a foto de posição 0 (papel `frasco`).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_id | uuid FK → products | |
| url | text | Vercel Blob ou `/uploads/` local; o arquivo nunca fica no banco |
| role | enum(frasco, ambiente_claro, ambiente_escuro) | |
| position | int | CHECK `product_images_position_non_negative`; o serviço renumera de 0 em diante; posição 0 = principal (copiada para `products.image_url`) |
| alt_text | text? | |
| created_at / updated_at / created_by / deleted_at | — | remoção é lógica (`deleted_at`) |

Índice `(company_id, product_id, position)`. Até 10 fotos ativas por produto (`IMAGE_LIMIT`).
RLS `tenant_isolation`.

**API** (`manage_catalog`): `POST /catalog/products/:id/images`, `PATCH .../images/:imageId`
(papel, texto alternativo), `PUT .../images/order` (`IMAGE_ORDER_INVALID` se a lista não for
exatamente as fotos ativas), `DELETE .../images/:imageId`. Auditoria `product_image.added`,
`product_image.updated`, `product_image.reordered`, `product_image.removed`.

### `product_channel_listings`
Publicação do produto por canal (hoje só `site`). Fase 2, PR-C.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_id | uuid FK → products | |
| channel | enum IntegrationChannel | a API só aceita `site` (`CHANNEL_NOT_FOUND`) |
| published | boolean | |
| featured | boolean | vitrine |
| position | int? | ordem na vitrine |
| published_at | timestamp? | gravada na primeira publicação |
| updated_by | uuid? | |
| created_at / updated_at | — | |

Constraints: `UNIQUE(company_id, product_id, channel)`. RLS `tenant_isolation`.

Regras: publicar exige produto ativo, slug, descrição curta, ao menos uma foto e preço > 0
(do site, senão da loja) em alguma variação ativa visível no site; senão `PUBLISH_REQUIREMENTS`
com `details.missing`. Com o produto publicado, a API recusa (`PUBLISHED_REQUIREMENTS`) a
edição, remoção de foto ou desativação de variação que quebraria um desses requisitos.
Desativar o produto tira-o do site.

**API**: `PUT /catalog/products/:id/channels/site` (`manage_catalog`). Auditoria
`product.channel_listing_updated`.

### `variant_channel_listings`
Visibilidade de cada variação por canal. Sem linha = visível. Fase 2, PR-C.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_variant_id | uuid FK → product_variants | |
| channel | enum IntegrationChannel | |
| published | boolean | |
| updated_by | uuid? | |
| created_at / updated_at | — | |

Constraints: `UNIQUE(company_id, product_variant_id, channel)`. RLS `tenant_isolation`.

**API**: `PUT /catalog/products/:id/variants/:variantId/channels/site` (`manage_catalog`).
Auditoria `product_variant.channel_listing_updated`.

### `olfactory_terms`
Listas da curadoria (ADR-0009, item 5; ADR-0019, item 4). Fase 2, PR-D, migration
`20261208120000_olfactory_profiles`. Uma tabela para as seis listas, separadas por `kind`.
A empresa recebe uma cópia das listas do protótipo (7 famílias, 8 sensações, 13 contextos,
8 eixos, 33 acordes e 100 notas, em `olfactory-defaults.ts`) na primeira vez que usa a
curadoria.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| kind | enum(family, sensation, context, axis, accord, note) | a lista |
| code | text | código estável usado pelo site (`^[a-z0-9]+(_[a-z0-9]+)*$`); não muda ao renomear |
| name | text | único por lista, ignorando maiúsculas (`TERM_IN_USE`) |
| description | text? | |
| group_code | text? | só contexto: `clima`, `estacao`, `ocasiao` ou `periodo` (obrigatório) |
| color | text? | só nota: `#rrggbb` |
| position | int | ordem na lista |
| active | boolean | termo nunca é apagado; desativado some das fichas novas e fica nas que já o usam |
| created_at / updated_at / created_by | — | |

Constraints: `UNIQUE(company_id, kind, code)` · índice `(company_id, kind, position)`. RLS
`tenant_isolation`.

**API**: `GET /catalog/olfactory-terms?kind=` (`view_catalog`), `POST` e
`PATCH /catalog/olfactory-terms/:id` (`manage_catalog`). Auditoria `olfactory_term.created`
e `olfactory_term.updated`.

### `olfactory_profiles`
Ficha olfativa e conteúdo editorial do produto (1 para 1). Fase 2, PR-D.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_id | uuid FK → products, único | |
| family_id | uuid? FK → olfactory_terms | termo da lista `family` |
| fixation / projection | int? | 1 a 5 (CHECK) |
| status | enum(em_revisao, aprovada) | salvar sempre volta para `em_revisao` |
| notes_undisclosed | boolean | a marca não divulga a composição: dispensa as notas na aprovação |
| tagline, story, persona | text? | frase de impacto, história e "para quem é" (ADR-0019, item 1) |
| journey_top / journey_heart / journey_base | text? | jornada em três tempos |
| if_fabric / if_hour / if_place / if_sound | text? | "se fosse…" |
| aura_colors | text[] | até 3 cores (CHECK) |
| reviewed_by / reviewed_at | — | quem aprovou e quando; limpos ao salvar |
| created_at / updated_at / created_by / updated_by | — | |

Índice `(company_id, status)`. RLS `tenant_isolation`.

Aprovar exige família, fixação, projeção, todos os eixos e contextos ativos com valor, ao
menos uma sensação e as notas (ou `notes_undisclosed`); senão `PROFILE_INCOMPLETE` com
`details.missing`. Só o canal mostra a ficha aprovada (rotas do canal, PR-F).

**API**: `GET /catalog/products/:id/olfactory-profile` (`view_catalog`),
`PUT` (`manage_catalog`, grava a ficha inteira) e `POST .../approve`
(`approve_olfactory_profile`, só o proprietário). Auditoria `olfactory_profile.saved` e
`olfactory_profile.approved`.

### `olfactory_profile_items`
Termos ligados à ficha. Fase 2, PR-D.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| profile_id | uuid FK → olfactory_profiles (cascade) | |
| term_id | uuid FK → olfactory_terms | da empresa e da lista certa (`INVALID_TERM`) |
| kind | enum OlfactoryTermKind | nunca `family` (CHECK) |
| layer | enum(saida, coracao, fundo)? | só nota, e obrigatória nela (CHECK) |
| value | int? | eixo 0 a 10; contexto e acorde 0 a 100; nota e sensação sem valor (CHECK) |
| position | int | ordem salva |

Constraints: `UNIQUE(profile_id, term_id)` (uma nota fica numa camada só) · índice
`(company_id, term_id)`. RLS `tenant_isolation`.

### `olfactory_references`
Referências "Lembra" da ficha (ADR-0009, item 6). Fase 2, PR-D.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| profile_id | uuid FK → olfactory_profiles (cascade) | |
| type | enum(inspiracao_documentada, similaridade_validada, caracteristicas_compartilhadas) | obrigatório |
| name | text | perfume de referência |
| brand / comment | text? | |
| position | int | |

Índice `(company_id, profile_id)`. RLS `tenant_isolation`. Só sai no canal com a ficha
aprovada e a publicação de referências liberada nas configurações (ADR-0019, item 6; PR-F).

### `product_tags`
Tabela de associação explícita `products` ↔ `tags` (em vez de m:n implícito do Prisma), para
cumprir TA-DATA-001/002 também no vínculo.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_id | uuid FK → products | |
| tag_id | uuid FK → tags | |
| created_at / created_by / deleted_at | — | TA-DATA-001 (sem `updated_at`: associação não é editada, só criada/removida) |

Constraints: `UNIQUE(product_id, tag_id)` · índice `(company_id)`.

---

## Inventory

Fonte: `apps/api/prisma/schema.prisma`, migration `20260804175603_add_inventory_purchasing`.

### `stock_balances`
Saldo materializado por variante — **exceção documentada a TA-DATA-001** (mesmo espírito de
`refresh_tokens`): é uma projeção reconciliável do somatório de `stock_movements` (RN
10.7.4/10.7.5), não um registro de negócio próprio — por isso sem `created_by`/`deleted_at`.
`disponível = físico - reservado`; físico não é armazenado, é `quantity_available +
quantity_reserved`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_variant_id | uuid FK → product_variants | |
| quantity_available | numeric(14,3) | reserveStock/releaseReservation deslocam pra/de `quantity_reserved` (migration `20260810141344_add_stock_reservation_transit`) |
| quantity_reserved | numeric(14,3) | soma de `stock_reservations` `active` da variante |
| quantity_in_transit | numeric(14,3) | soma de itens de compras `ordered` ainda não recebidos (RN-STK-018) — puramente informativo, não compõe `quantity_available` |
| updated_at | timestamptz | |

Constraints:
- `UNIQUE(company_id, product_variant_id)`.
- `CHECK (quantity_reserved >= 0)` e `CHECK (quantity_in_transit >= 0)`, como `NOT VALID`:
  valem para toda escrita nova (migration `20261201120100_stock_balance_guard`).
- *Trigger* `stock_balances_guard`: recusa que `quantity_available` **diminua** para negativo
  quando a empresa não tem `allow_negative_stock`. Uma entrada que melhora um saldo já negativo
  continua permitida.

As baixas do disponível na aplicação são condicionais e atômicas
(`InventoryService.decrementAvailable`): o `UPDATE` só acontece se ainda houver saldo no
momento da escrita.

### `stock_movements`
Registro **imutável** (RN 10.7.1/10.7.2/10.7.3) — toda alteração de estoque gera uma
movimentação, nunca é editada nem apagada; correções são movimentações compensatórias. Por
ser append-only, sem `updated_at`/`deleted_at` (mesma exceção de `stock_balances`).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_variant_id | uuid FK → product_variants | |
| type | enum(in, out, adjustment, return, reservation, release) | `reservation`/`release` adicionados na migration `20260810141344_add_stock_reservation_transit`; não alteram o físico, só documentam o deslocamento entre `quantity_available` e `quantity_reserved` |
| quantity | numeric(14,3) | com sinal |
| unit_cost | numeric(14,4)? | |
| origin_type | enum(purchase, adjustment, return, sale, kit_assembly, fractioning) | `sale` adicionado na migration `20260804183648_add_sales_customers_payments`; `kit_assembly` (montagem/desmontagem de kit, origem em `kit_assemblies`) na `20261116204001_kits_and_gifts`; `fractioning` (abertura de frasco, origem em `open_bottles`; decants e embalagens, origem em `fractionings`) na `20261208150000_fractioning` |
| origin_id | uuid | referência polimórfica (compra, ajuste, devolução, venda) |
| created_at / created_by | — | sem `updated_at`/`deleted_at` — imutável |

Índice: `(company_id, product_variant_id)`.

**Consulta:** `GET /inventory/movements` inclui a identificação da variação/produto e, quando
a origem é um ajuste manual, motivo e sinalização de aprovação. O filtro opcional
`productVariantId` e o escopo obrigatório de `company_id` permanecem aplicados.

### `open_bottles`
Frasco aberto para fracionamento de decants (ADR-0006, Fase 2 PR-E). Abrir tira 1 unidade da
variação `frasco` do estoque (`stock_movements.origin_type = fractioning`); a partir daí o
volume restante vive aqui, fora de `stock_balances`. Migration `20261208150000_fractioning`,
com RLS.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_variant_id | uuid FK → product_variants | variação `frasco`, com volume, de produto que não é kit |
| original_ml | numeric(10,2) | volume do frasco; CHECK `> 0` |
| remaining_ml | numeric(10,2) | CHECK `0 <= remaining_ml <= original_ml`; baixa atômica (`UPDATE ... WHERE remaining_ml >= volume`) |
| unit_cost | numeric(14,4) | custo médio da variação na abertura; custo por ml = `unit_cost / original_ml` |
| status | enum(open, exhausted) | `exhausted` ao chegar a 0 ml; reversão volta a `open` |
| opened_at / created_by / updated_at | — | |

### `fractionings`
Operação sobre um frasco aberto. Registro imutável: desfazer cria uma linha `reversal`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| open_bottle_id | uuid FK → open_bottles | |
| type | enum(fraction, reversal) | |
| decant_variant_id | uuid? FK → product_variants | variação `decant` ativa do mesmo produto; nula numa operação só de perda |
| quantity | int | decants gerados (ou devolvidos, na reversão); CHECK `>= 0` |
| decant_ml | numeric(10,2)? | volume de cada decant |
| volume_ml | numeric(10,2) | volume tirado do frasco (decants + perda); negativo na reversão |
| loss_ml / loss_reason | numeric(10,2) / text? | perda informada a cada operação; motivo obrigatório se `loss_ml > 0`; CHECK `>= 0` |
| unit_cost | numeric(14,4)? | custo de cada decant = custo por ml × `decant_ml` + embalagens; entra no custo médio do decant |
| loss_cost | numeric(14,4) | custo por ml × `loss_ml`. Fase 3, PR-E (ADR-0021, item 4): entra na DRE do mês da operação, na linha "Perdas no fracionamento" (`fractioningLosses`), abaixo do CMV; a reversão não devolve a perda |
| packaging | jsonb | `[{productVariantId, unitCost}]`: embalagens (outros produtos de estoque, não kit), 1 por decant |
| reversed_id | uuid? FK → fractionings | na linha `reversal`, a operação desfeita; CHECK obriga o vínculo quando `type = reversal` |
| created_at / created_by | — | sem `updated_at` |

**Endpoints:** `GET /inventory/fractioning/products/:productId` (`view_inventory`; frascos
com operações e quantidade ainda reversível), `POST /inventory/fractioning/bottles`,
`POST .../bottles/:bottleId/fraction` e `POST .../operations/:operationId/reverse`
(`adjust_stock`, com `Idempotency-Key`). A reversão só devolve decants ainda em estoque
(`DECANT_ALREADY_SOLD`), até o que a operação gerou. **Auditoria:** `open_bottle.opened`,
`fractioning.created`, `fractioning.reversed`.

### `stock_adjustments`
Complementa uma `stock_movement(type=adjustment)` com motivo (RN 10.7.9) e aprovação (RN
10.7.10). `requires_approval` calculado por um limiar fixo no `InventoryService` (50 unidades)
— sem fila de aprovação real ainda; `approved_by` é preenchido com o próprio ator no MVP.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| product_variant_id | uuid FK → product_variants | |
| stock_movement_id | uuid UNIQUE FK → stock_movements | |
| reason | text | |
| requires_approval | boolean | |
| approved_by | uuid? FK → users | |
| created_at / created_by / deleted_at | — | TA-DATA-001 (sem `updated_at`) |

Índice: `(company_id, product_variant_id)`.

### `stock_reservations`
Reserva de estoque pra um cliente, sem confirmar a venda ainda (RN "estoque reservado deverá
reservar estoque"/"disponível = físico - reservado"). `sale_id` ganhou FK real na migration
`20260810141344_add_stock_reservation_transit` (era uma referência sem FK até então, porque
`Sale` não existia quando este modelo foi criado). Criada por `SalesService.reserve()`
(`POST /sales/:id/reserve`, exige `customerId`, só a partir de `draft`) — sempre a venda
inteira, sem seleção parcial de item. `confirm()` de uma venda `reserved` chama
`InventoryService.consumeReservation()` (marca `consumed`); `cancel()` chama
`releaseReservation()` (marca `released`, devolve a quantidade pra `quantity_available`). A
reserva da venda presencial não expira.

**Fase 3, PR-D (ADR-0022, item 3; K5):** a venda do site (`SiteSalesService.place`) reserva cada
item disponível com `expires_at` = agora + `companies.site_reservation_minutes`. A expiração é
preguiçosa: antes de qualquer baixa ou reserva da variação, `InventoryService.freeExpiredReservations`
marca as vencidas como `expired`, grava o movimento `release` e devolve a quantidade ao
disponível; as leituras (saldo do ERP e disponibilidade do canal) somam a reserva vencida ao
disponível sem escrever. Desde o PR-H, o job agendado devolve ao disponível as reservas
vencidas que sobraram, com movimento de liberação. Confirmar uma venda cuja reserva venceu
dá 409 `RESERVATION_EXPIRED`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sale_id | uuid FK → sales | |
| product_variant_id | uuid FK → product_variants | |
| quantity | numeric(14,3) | |
| status | enum(active, released, consumed, expired) | `expired`: Fase 3, PR-D |
| expires_at | timestamp? | Fase 3, PR-D: nulo na venda presencial (não expira) |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índices: `(company_id, product_variant_id)`, `(company_id, sale_id)`.

---

## Purchasing

Fonte: `apps/api/prisma/schema.prisma`, migration `20260804175603_add_inventory_purchasing`.

### `suppliers`

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| name | text | |
| document / contact_name / phone / whatsapp / email | text? | |
| status | enum(active, inactive) | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, status)`.

**API**: `PATCH /purchasing/suppliers/:id` (campos cadastrais) e `PATCH /:id/reactivate`,
mesmo padrão de `products` acima. `GET /purchasing/suppliers` também aceita
`q`/`page`/`pageSize` opcionais, retrocompatível (sem `page`, array completo, usado pelo
seletor de fornecedor em Compras).
`GET /purchasing/suppliers/:id` retorna a ficha agregada, com totais normalizados em BRL via
`exchange_rate`, saldo de contas a pagar e até cinco compras recentes, sempre filtrados por
`company_id`.

### `purchases`
Sem status financeiro ainda (Payables é Fase 4, fora de escopo — sinalizado explicitamente).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| supplier_id | uuid? FK → suppliers | |
| status | enum(draft, ordered, partially_received, received, cancelled) | |
| currency | text | default `BRL` |
| exchange_rate | numeric(14,6)? | |
| exchange_rate_date | timestamptz? | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, status)`.

### `purchase_items`
`quantity_received` é materializado (somatório de `purchase_receipt_items` deste item),
atualizado transacionalmente pelo recebimento — mesmo padrão de "saldo materializado,
reconciliável" de `stock_balances`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| purchase_id | uuid FK → purchases | |
| product_variant_id | uuid FK → product_variants | |
| quantity | numeric(14,3) | |
| unit_cost_origin_currency | numeric(14,4) | |
| quantity_received | numeric(14,3) | materializado, default 0 |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, purchase_id)`.

### `purchase_receipts`
Um recebimento (total ou parcial, RN 10.6.4/10.6.5/10.6.14) — evento concluído, nunca editado
depois de criado (sem `updated_at`, mesma lógica de `stock_movements`).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| purchase_id | uuid FK → purchases | |
| received_at | timestamptz | |
| created_at / created_by / deleted_at | — | sem `updated_at` |

Índice: `(company_id, purchase_id)`.

### `purchase_receipt_items`
`unit_cost_final` já inclui o rateio de custos adicionais (frete etc.) — é o valor que
alimenta o cálculo de custo médio móvel (RN 11.4), via `InventoryService.receiveGoods()`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| purchase_receipt_id | uuid FK → purchase_receipts | |
| purchase_item_id | uuid FK → purchase_items | |
| product_variant_id | uuid FK → product_variants | |
| quantity_received | numeric(14,3) | |
| unit_cost_final | numeric(14,4) | |
| created_at / created_by / deleted_at | — | sem `updated_at` |

Índice: `(company_id, purchase_receipt_id)`.

### `purchase_cost_allocations`
Rateio de custos adicionais (frete etc.) por item do recebimento — método inicial
proporcional ao valor dos itens (RN 10.6, exemplo de cálculo §10.6: 10un × R$100 + frete R$100
→ custo unitário final R$110, coberto pelo teste de integração de Purchasing).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| purchase_receipt_id | uuid FK → purchase_receipts | |
| purchase_receipt_item_id | uuid FK → purchase_receipt_items | |
| type | text | ex.: `freight` |
| amount | numeric(14,2) | valor já rateado para este item |
| created_at / created_by / deleted_at | — | sem `updated_at` |

Índice: `(company_id, purchase_receipt_id)`.

---

## Customers, Payments, Sales

Fonte: `apps/api/prisma/schema.prisma`, migration `20260804183648_add_sales_customers_payments`.
Escopo desta fase: **só venda à vista** — sem parcelamento, sem conta a receber (Receivables é
Fase 4). Ver decisão registrada no histórico de commits (Fase 3).

### `customers`

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| name | text | |
| whatsapp / phone / email / instagram | text? | duplicidade não é bloqueada — RN 10.9.3 diz que gera alerta (UX de frontend), não erro de backend |
| birth_date | date? | |
| marketing_consent_at | timestamp? | aceite de ofertas (BR §10.9, regra 9), data do servidor — migration `20261116210459_campaigns_and_consent` |
| marketing_consent_source | enum(in_person, whatsapp, instagram, other, site)? | onde o cliente aceitou. `site` só é gravado pelo pedido do canal, com a caixa de ofertas marcada (ADR-0025, item 20); a equipe não pode escolhê-lo. Migration `20261223120000_site_order_extras` |
| marketing_opt_out_at | timestamp? | saiu das ofertas; consentimento vigente = `consent_at` preenchido e `opt_out_at` nulo. Aceitar de novo limpa este campo. Cada mudança gera `audit_logs` (`customer.marketing_consent_granted` / `_revoked`) — é o histórico do aceite |
| status | enum(active, inactive) | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, status)`.

**Consentimento**: `PUT /customers/:id/marketing-consent` (manage_customers) com
`{ granted, source }`; `POST /customers` aceita `marketingConsentSource` para já cadastrar com o
aceite. O consentimento nunca é editado pelo `PATCH` cadastral.

**API**: `PATCH /customers/:id` (campos cadastrais) e `PATCH /:id/reactivate`, mesmo padrão de
`products`/`suppliers` acima. `GET /customers` também aceita `q`/`page`/`pageSize` opcionais,
retrocompatível (sem `page`, array completo, usado pelo seletor de cliente em Vendas).
`GET /customers/:id` retorna a ficha agregada, com indicadores em `Decimal`, saldo de
recebíveis e até cinco vendas recentes, sempre filtrados por `company_id`.

### `campaigns`
Campanha (BR §10.9, regra 10) — migration `20261116210459_campaigns_and_consent`. O público é
calculado na hora, sempre entre clientes ativos com consentimento vigente.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | RLS `tenant_isolation` |
| title | text | só para o usuário |
| message | text | `{nome}` vira o primeiro nome do cliente (na tela) |
| image_url | text? | mesma origem aceita das fotos de produto (Vercel Blob / `/uploads`, ADR-0003) |
| audience | enum(all, birthdays, brand, inactive) | aniversariantes = mês atual no fuso de São Paulo; inativos = já compraram e não compram há X dias |
| audience_brand_id | uuid? FK → brands | só para `brand` |
| audience_inactive_days | int? | só para `inactive` |
| created_at / updated_at / created_by / deleted_at | — | arquivar = `deleted_at`; envios permanecem |

Índice: `(company_id, created_at)`.

**API** (permissões de clientes): `GET /campaigns`, `GET /campaigns/:id` (com `recipients`,
`withoutPhone`, `sentCount`) e `POST /campaigns/preview` exigem `view_customers`; `POST`,
`PATCH /:id`, `PATCH /:id/archive` e `POST /:id/deliveries` exigem `manage_customers`.

### `campaign_deliveries`
Envio 1 a 1 marcado pelo usuário (BR §10.9, regra 11). Append-only.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | RLS `tenant_isolation` |
| campaign_id | uuid FK → campaigns | |
| customer_id | uuid FK → customers | precisa estar no público e com consentimento no momento da marcação |
| sent_at | timestamp | |
| sent_by | uuid? FK → users | |

Constraints: `UNIQUE(campaign_id, customer_id)` (marcar de novo não duplica) · índice
`(company_id, campaign_id)`.

### `payment_methods`
Sem prazo de recebimento nem configuração de parcelas ainda (venda só à vista nesta fase).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| type | enum(cash, pix, debit_card, credit_card, bank_transfer, store_credit, other) | |
| name | text | |
| fee_rate | numeric(7,4)? | percentual |
| fee_fixed | numeric(14,2)? | |
| financial_account_id | uuid? FK → financial_accounts | adicionado na migration `20260804190647_add_finance` — conta de destino (§10.12); quando presente, uma venda à vista confirmada gera uma `financial_transaction` real |
| pix_key | text? | chave Pix normalizada (CPF/CNPJ só dígitos, celular `+55…`, e-mail/aleatória em minúsculas) para o QR Code da venda (BR §10.12, regra 8) — migration `20261117132716_pix_key_and_receipt_links` |
| pix_merchant_name | text? | nome de quem recebe (até 25 caracteres no BR Code) |
| pix_merchant_city | text? | cidade de quem recebe (até 15 caracteres) |
| status | enum(active, inactive) | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, status)`.

### `sales`
`cmv_calculated`/`gross_profit_calculated` são recalculados tanto na confirmação quanto numa
devolução (RN 10.11.8: "CMV deverá ser revertido proporcionalmente aos itens devolvidos") — sem
precisar de um módulo de Reporting.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| customer_id | uuid? FK → customers | opcional (RN 10.9.1) |
| channel | enum(presencial, whatsapp, instagram, catalogo, outro, site) | simplificado — sem `marketplace` (futuro). `site` (Fase 3, PR-D, ADR-0022): criada só por `SiteSalesService`, com preço do ERP (D12); a tela de vendas não cria nem edita venda do site (`SITE_SALE_LOCKED`) |
| status | enum(draft, reserved, confirmed, cancelled, partially_returned, returned) | simplificado (doc autoriza — "poderá simplificar os status no MVP") — sem `paga`/`entregue` separados; `reserved` adicionado na migration `20260810141344_add_stock_reservation_transit` |
| subtotal | numeric(14,2) | soma de quantidade × preço unitário |
| discount | numeric(14,2) | só o desconto geral da venda (desconto por item fica em `sale_items.discount`) |
| total | numeric(14,2) | receita líquida |
| cmv_calculated | numeric(14,2)? | |
| gross_profit_calculated | numeric(14,2)? | |
| confirmed_at | timestamp? | data da confirmação: é a data de receita, CMV e lucro nos relatórios e na DRE. Nula enquanto não confirmada. Vendas antigas preenchidas pela auditoria `sale.confirmed` (ou `created_at`) na migration `20261201120000_sales_confirmed_at` |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índices: `(company_id, status)`, `(company_id, confirmed_at)`.

Concorrência: reservar, confirmar, cancelar e devolver travam a linha da venda
(`SELECT ... FOR UPDATE`) até o fim da transação da requisição. Duas ações simultâneas sobre a
mesma venda nunca passam juntas.

### `sale_items`
`quantity_returned` é materializado (somatório de `sale_return_items` deste item), mesmo
padrão de `purchase_items.quantity_received`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sale_id | uuid FK → sales | |
| product_variant_id | uuid FK → product_variants | |
| quantity | numeric(14,3) | |
| unit_price | numeric(14,2) | |
| discount | numeric(14,2) | desconto deste item |
| unit_cost_at_sale | numeric(14,4)? | congelado na confirmação (RN 10.10.9/10.10.10) — o CMV histórico nunca muda quando o custo atual do produto muda |
| quantity_returned | numeric(14,3) | materializado, default 0 |
| is_gift | boolean | brinde (BR §10.10, regra 19): o servidor zera `unit_price`/`discount`; sai do estoque e `unit_cost_at_sale` entra no CMV. O dashboard soma `giftCost`/`giftCount` do período (só para `view_cost`) — migration `20261116204001_kits_and_gifts` |
| kit_components | jsonb? | só para kit "na hora": peças baixadas por UMA unidade do kit, `[{ productVariantId, quantity, unitCost }]`, congeladas na reserva/confirmação para que cancelamento e devolução devolvam exatamente o que saiu. `unit_cost_at_sale` = soma de `quantity × unitCost` |
| fulfillment | enum `SaleItemFulfillment`? | só na venda do site (Fase 3, PR-F; ADR-0022, item 5): `reserved` (reservado no pedido) ou `on_order` (por encomenda, sem reserva até a compra chegar, PR-G). Pedido com item `on_order` não vai para `shipped` |
| purchase_item_id | uuid? | FK `purchase_items` (SET NULL). Fase 3, PR-G (ADR-0005, item 4): item por encomenda de pedido pago ligado ao item da compra que vai trazê-lo. A soma ligada a um item de compra não passa do que falta receber. No recebimento, a mercadoria é reservada para os pedidos ligados, do pagamento mais antigo ao mais novo, quando dá para o item inteiro. Migration `20261215120000_backorder_purchase_link` |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, sale_id)`.

**Chave Pix:** `PUT /payments/methods/:id/pix` (`manage_payment_methods`), só em forma do tipo
`pix`; `{ key: null }` remove. Cada alteração gera `audit_logs` (`payment_method.pix_key_updated`).
O "Pix copia e cola" é montado no web (`lib/pix.ts`) com o valor da venda; o sistema não confirma
o recebimento sozinho.

### `sale_receipt_links`
Link público do recibo (BR §10.10, regra 26; ADR-0004) — migration
`20261117132716_pix_key_and_receipt_links`. **Sem RLS** (exceção documentada, como
`invitations`): o recibo abre sem login, então o token é resolvido antes de haver empresa no
contexto. Guarda só o vínculo; os dados do recibo são lidos depois com RLS.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sale_id | uuid FK → sales | |
| token | text UNIQUE | 32 bytes aleatórios em base64url |
| created_at / created_by | — | criado na confirmação da venda (ou ao abrir o recibo de venda antiga) |
| revoked_at | timestamp? | preenchido ao gerar link novo; link revogado responde 404 |

Índice: `(company_id, sale_id)`.

**API:** `POST /sales/:id/receipt-link` (`manage_sales`) devolve o link ativo (cria se faltar);
`{ rotate: true }` revoga e cria outro. `GET /public/receipts/:token` (sem login) devolve só os
campos do recibo.

### `integration_clients`
Credencial de canal (ADR-0008; Fase 1, PR-D), migration `20261201140000_integration_clients`.
**Sem RLS** (exceção documentada, decisão D3, como `sale_receipt_links` e `invitations`): a
credencial chega sem empresa no contexto e é localizada pelo prefixo. Toda consulta da gestão
filtra pela empresa do token; a rota de canal usa a empresa da credencial e abre a transação
com RLS. O papel `erp_mafa_app` não tem `DELETE`: credencial é revogada, nunca apagada.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| channel | enum `IntegrationChannel` | hoje só `site` |
| name | text | nome dado pela equipe |
| prefix | text UNIQUE | 12 caracteres públicos; a credencial é `mfs_<prefix>_<segredo>` |
| secret_hash | text | argon2id do segredo (256 bits); o segredo só aparece na criação |
| scopes | text[] | `catalog:read`, `orders:read`, `orders:write`, `payments:write` (ADR-0008) |
| last_used_at | timestamp? | atualizado no máximo uma vez por minuto |
| created_at / created_by | — | `created_by` FK → users |
| revoked_at / revoked_by | timestamp? / uuid? | revogada é recusada (401) já na requisição seguinte |
| webhook_url | text? | Fase 3, PR-H (D21): endereço que recebe os eventos; `https://` (http só fora de produção) |
| webhook_secret | text? | `whsec_…` da assinatura HMAC (ADR-0023); legível porque a assinatura precisa dele; sai só na resposta de `PUT …/webhook` |
| webhook_updated_at | timestamp? | última troca ou remoção do webhook |

Índice: `(company_id)`. CHECK: `webhook_url` e `webhook_secret` existem juntos ou nenhum.
Auditoria: `integration_client.created`, `integration_client.revoked`,
`integration_client.webhook_set` e `integration_client.webhook_removed`, sem segredo.
Rotas (`manage_integrations`): `PUT /integrations/clients/:id/webhook` (gera segredo novo) e
`DELETE /integrations/clients/:id/webhook`.

**API:** gestão em `/integrations/clients` (`GET`, `POST`, `PATCH /:id/revoke`) com
`manage_integrations` (só o proprietário, D9). Rotas de canal em `/storefront/*` com
`IntegrationAuthGuard`: escopo por rota (403 sem ele), `Idempotency-Key` obrigatório nas rotas
com efeito e limite por credencial (`RATE_LIMIT_CHANNEL_PER_CREDENTIAL`, padrão 600/min).

**Catálogo do canal (Fase 2, PR-F; escopo `catalog:read`):**
- `GET /storefront/catalog/products`: produtos ativos, publicados no site, com slug e
  descrição curta; variações ativas, não tiradas do site e com preço maior que zero. Preço do
  site = o próprio da variação, senão o da loja (ADR-0018). Família só com ficha aprovada.
- `GET /storefront/catalog/products/:slug`: o mesmo, mais descrição longa, fotos e a ficha
  olfativa **só aprovada**. Referências a marcas de terceiros só com
  `companies.publish_olfactory_references` ligado; senão, lista vazia. 404 igual para
  inexistente, não publicado ou slug fora do formato.
- `GET /storefront/catalog/olfactory-profiles` (Fase 5, PR-B): `slug` e ficha **aprovada** de
  cada produto que está na lista, numa consulta só, com a mesma regra das referências.
- Cada variação traz `delivery` (Fase 5, PR-B): prazo em dias úteis, até 15 quando a
  disponibilidade é `on_order` (D19); nulo quando `unavailable`.
- Respostas por lista fechada: as consultas usam `select` campo a campo e a resposta é
  validada pelos esquemas `strict` de `@erp-mafa/storefront-contracts`. Nunca saem custo,
  margem, fornecedor nem saldo de estoque (D10: disponibilidade por estado só na Fase 3).
  O teste `storefront-catalog-tenant` percorre todas as chaves das respostas do canal.

### `sale_payments`
Criado só na confirmação — imutável dali em diante (sem `updated_at`, mesma lógica de
`purchase_receipts`). Sem `financial_transaction`/livro-caixa ainda (CashFlow é Fase 4).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sale_id | uuid FK → sales | |
| payment_method_id | uuid FK → payment_methods | |
| amount | numeric(14,2) | valor bruto pago pelo cliente |
| fee_amount | numeric(14,2) | calculado a partir de `payment_methods.fee_rate`/`fee_fixed` |
| net_amount | numeric(14,2) | `amount - fee_amount` |
| created_at / created_by / deleted_at | — | sem `updated_at` |

Índice: `(company_id, sale_id)`.

### `sale_returns`
Evento de devolução (imutável, sem `updated_at` — mesma lógica de `purchase_receipts`).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sale_id | uuid FK → sales | |
| reason | text | |
| created_at / created_by / deleted_at | — | sem `updated_at` |

Índice: `(company_id, sale_id)`.

### `sale_return_items`
`condition=damaged` **nunca** volta ao estoque disponível nesta fase — não existe bucket de
"estoque indisponível" no modelo atual (decisão explícita da Fase 3, mesmo espírito da decisão
sobre compra já recebida na Fase 2).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| sale_return_id | uuid FK → sale_returns | |
| sale_item_id | uuid FK → sale_items | |
| product_variant_id | uuid FK → product_variants | |
| quantity | numeric(14,3) | |
| condition | enum(apt, damaged) | |
| created_at / created_by / deleted_at | — | sem `updated_at` |

Índice: `(company_id, sale_return_id)`.

---

## Financeiro (FinancialAccount, CashFlow, Receivables, Payables, Expenses)

Fonte: `apps/api/prisma/schema.prisma`, migration `20260804190647_add_finance`. Escopo desta
fase: módulos financeiros standalone + retrofit pontual do Sales (venda à vista gera uma
`financial_transaction` real quando a forma de pagamento tem conta vinculada). Venda a prazo
gerando `receivable` automático e compra gerando `payable` automático ficam pra depois.

### `financial_accounts`
Saldo **nunca é materializado** — sempre calculado por agregação de `financial_transactions`
(RN 10.13.3), evitando mais uma tabela pra reconciliar.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| name | text | |
| kind | enum(store, owner) | `owner` = conta do proprietário (BR §10.13 regra 10) — no máximo uma por empresa (garantido no serviço); fora do "dinheiro da loja" (regra 11). Migration `20261116190000_financial_real_balance` |
| status | enum(active, inactive) | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, status)`.

### `financial_transactions`
Lançamento realizado de caixa — **imutável** após criado (regra de integridade nº 10 do
Documento de Negócio). Convenção de sinal: `amount` positivo em `type=in`, negativo em
`type=out`/`transfer` de saída — assim `SUM(amount)` por conta já dá o saldo direto.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| financial_account_id | uuid FK → financial_accounts | |
| type | enum(in, out, transfer, adjustment) | |
| amount | numeric(14,2) | com sinal |
| origin_type | enum(sale_payment, sale_return, receivable_payment, payable_payment, expense, transfer, adjustment, opening_balance, balance_adjustment, owner_contribution, customer_advance, customer_refund) | `opening_balance` (saldo inicial, uma vez por conta), `balance_adjustment` (conferência com o banco) e `owner_contribution` (aporte) são `type = adjustment` e não entram na DRE — BR §10.13 regras 8–10. `customer_advance` (entrada do pagamento antecipado, líquida da tarifa) e `customer_refund` (saída do reembolso), Fase 3 PR-E (ADR-0021): nem receita nem despesa; `origin_id` aponta para `customer_advance_movements` |
| origin_id | uuid | referência polimórfica |
| description | text? | |
| occurred_at | timestamptz | |
| created_at / created_by | — | sem `updated_at`/`deleted_at` — imutável |

Índice: `(company_id, financial_account_id)`.

### `transfers`
Transferência entre contas próprias — **nunca** é receita/despesa (RN 10.13.2/10.16.5). Gera
duas `financial_transactions` (saída da origem, entrada no destino) com `origin_type=transfer`
e `origin_id` = este `transfer`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| from_account_id | uuid FK → financial_accounts | |
| to_account_id | uuid FK → financial_accounts | |
| amount | numeric(14,2) | |
| reason | text? | |
| created_at / created_by | — | sem `updated_at`/`deleted_at` |

Índice: `(company_id)`.

### `receivables` / `receivable_payments`
"Vencida" (RN 10.14.3) é computado na leitura (`due_date < hoje` e status pendente/parcial) —
sem job agendado no projeto ainda, sem status `overdue` armazenado. `amount_received` é
materializado; `pay()` nunca deixa superar `amount_original` (RN 10.14.2). Cancelar exige
motivo (RN 10.14.5) — `receivable_payments` é imutável (sem `updated_at`).

| Coluna (`receivables`) | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| customer_id | uuid? FK → customers | |
| sale_id | uuid? FK → sales | venda a prazo que originou as parcelas |
| installment_number / installment_count | integer? | posição e total da agenda gerada automaticamente |
| description | text | |
| amount_original | numeric(14,2) | |
| amount_received | numeric(14,2) | materializado, default 0 |
| due_date | timestamptz | |
| status | enum(pending, partially_received, received, cancelled) | |
| cancel_reason | text? | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

| Coluna (`receivable_payments`) | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| receivable_id | uuid FK → receivables | |
| financial_account_id | uuid FK → financial_accounts | |
| amount | numeric(14,2) | aplicado ao saldo da dívida |
| interest / discount | numeric(14,2)? | ajustam só o caixa recebido, não o saldo da dívida |
| paid_at | timestamptz | |
| created_at / created_by | — | sem `updated_at` |

Índices: `(company_id, status)` em `receivables`; `(company_id, receivable_id)` em
`receivable_payments`.

### `payables` / `payable_payments`
Estrutura simétrica a `receivables`/`receivable_payments`. Compras e despesas futuras podem
gerar várias parcelas; `expenses.payable_id` permanece como ponte de compatibilidade para a
primeira parcela.

| Coluna (`payables`) | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| supplier_id | uuid? FK → suppliers | |
| purchase_id | uuid? FK → purchases | compra que originou a agenda |
| expense_id | uuid? FK → expenses | despesa que originou a agenda |
| installment_number / installment_count | integer? | posição e total da agenda |
| description | text | |
| amount_original | numeric(14,2) | |
| amount_paid | numeric(14,2) | materializado, default 0 |
| due_date | timestamptz | |
| status | enum(pending, partially_paid, paid, cancelled) | |
| cancel_reason | text? | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

`payable_payments`: mesmas colunas de `receivable_payments`, trocando `receivable_id` por
`payable_id`.

Índices: `(company_id, status)` em `payables`; `(company_id, payable_id)` em
`payable_payments`.

### `expenses`
RN 10.15.1/10.15.2/10.15.3: registrar uma despesa não significa pagá-la. Criada com
`paidNow=true` (na API) gera uma `financial_transaction` de saída direto (`status=paid`);
criada como despesa futura (`paidNow=false`) gera automaticamente uma ou mais parcelas em
`payables`; `payable_id` aponta para a primeira por compatibilidade — pagar depois é baixar
essas contas, sem endpoint de
pagamento duplicado em `expenses`.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| description | text | |
| category | enum(mercadorias, frete, embalagem, publicidade, plataforma, telefone, internet, aluguel, energia, transporte, combustivel, taxa, imposto, manutencao, pro_labore, retirada, despesa_administrativa, perda, outra) | §10.15 |
| amount | numeric(14,2) | |
| competence_date | timestamptz | |
| due_date | timestamptz? | obrigatório quando `paidNow=false` |
| paid_at | timestamptz? | preenchido quando `paidNow=true` |
| financial_account_id | uuid? FK → financial_accounts | preenchido quando `paidNow=true` |
| payable_id | uuid? UNIQUE FK → payables | preenchido quando `paidNow=false` |
| status | enum(pending, paid, cancelled) | |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

Índice: `(company_id, status)`.

### `inventory_counts` / `inventory_count_items`
Inventário físico em duas fases. O rascunho congela o saldo esperado por variante; concluir
gera `stock_movements` e `stock_adjustments` somente para divergências, preservando o histórico.

| Coluna (`inventory_counts`) | Tipo | Notas |
|---|---|---|
| id / company_id | uuid | PK e escopo do tenant |
| status | enum(draft, completed, cancelled) | somente rascunho aceita contagens |
| notes | text? | observação operacional |
| completed_at / completed_by | timestamptz? / uuid? | autoria da conclusão |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

| Coluna (`inventory_count_items`) | Tipo | Notas |
|---|---|---|
| id / company_id | uuid | PK e escopo do tenant |
| inventory_count_id | uuid FK → inventory_counts | |
| product_variant_id | uuid FK → product_variants | único por inventário |
| expected_quantity / counted_quantity | numeric(14,3) | foto do sistema e quantidade física |
| counted_at / counted_by | timestamptz? / uuid? | autoria da contagem |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

### `profit_distribution_policies`
Política temporal usada depois do resultado líquido da DRE. Não cria despesa nem altera o
lucro operacional; quando o resultado é negativo, a base distribuível é zero.

| Coluna | Tipo | Notas |
|---|---|---|
| id / company_id | uuid | PK e escopo do tenant |
| effective_from | date | uma política por empresa/data inicial |
| reinvestment_rate / pro_labore_rate | numeric(5,2) | percentuais |
| reserve_rate / marketing_rate | numeric(5,2) | percentuais; soma total = 100% |
| created_at / updated_at / created_by / deleted_at | — | TA-DATA-001 |

As tabelas novas de inventário/distribuição têm RLS forçada para `erp_mafa_app`, usando
`app.current_company_id`, como as demais tabelas operacionais.

### `customer_advances` / `customer_advance_movements`
Fase 3, PR-E (ADR-0021, itens 2 e 3; ADR-0014; plano da integração, seção 4): adiantamento do
cliente, um por venda. Migration `20261213120000_customer_advances`, RLS com `FORCE` nas duas.

`customer_advances`:

| Coluna | Tipo | Regras |
| --- | --- | --- |
| id | uuid | PK |
| company_id | uuid | FK `companies` |
| sale_id | uuid | FK `sales`, único (1:1) |
| balance | numeric(14,2) | saldo em aberto = obrigação de entrega; `CHECK` ≥ 0; toda baixa é `UPDATE` condicional |
| created_at / updated_at | timestamp | |

`customer_advance_movements` (imutável: o papel da aplicação só lê e insere):

| Coluna | Tipo | Regras |
| --- | --- | --- |
| id | uuid | PK |
| company_id | uuid | FK `companies` |
| customer_advance_id | uuid | FK `customer_advances` |
| type | enum `CustomerAdvanceMovementType` | `credit` (pagamento recebido antes da venda, soma ao saldo), `consume` (confirmação da venda, sem caixa), `refund` (reembolso antes da confirmação, reduz o saldo), `refund_after_sale` (devolve o valor consumido no cancelamento ou na devolução de venda confirmada) |
| amount | numeric(14,2) | `CHECK` > 0 |
| fee_amount | numeric(14,2) | tarifa do provedor no crédito; despesa do período da aprovação (DRE `paymentFees` por `occurred_at`); `CHECK` 0 ≤ tarifa ≤ valor |
| financial_account_id | uuid? | conta em que o dinheiro entrou (crédito) ou de onde saiu (reembolso) |
| payment_method_id | uuid? | forma usada no crédito |
| reason / reference | text? | motivo do reembolso e identificador ou comprovante do provedor (ADR-0014) |
| occurred_at / created_at / created_by | timestamp / uuid | |

Efeitos: o crédito lança no caixa o valor líquido da tarifa (origem `customer_advance`) e tira
a validade da reserva da venda (ADR-0022, item 3). `SalesService.confirm` consome o saldo antes
dos pagamentos informados; a venda quitada por adiantamento não tem `sale_payments`. O
cancelamento antes da confirmação reembolsa todo o saldo; o de venda confirmada, o consumido;
a devolução reembolsa primeiro a parte consumida. Saída de caixa de origem `customer_refund`
na conta do crédito. Auditoria: `customer_advance.credited`, `customer_advance.refunded`.

**API:** `GET /reporting/obligations` (`view_reports`): total, faixas de idade (até 7, 8 a 15,
16 a 30 e mais de 30 dias desde o primeiro pagamento) e a lista por venda. O dashboard ganha
`deliveryObligations` ao lado de `cashBalance` (`view_cash_flow`). O registro do pagamento e do
reembolso pela equipe ganha rota no PR-F (tela Pedidos).

### `online_orders` e `online_order_status_changes` (Fase 3, PR-F)

Pedido online ligado 1:1 a uma venda `site` (ADR-0012; ADR-0022, itens 1, 6, 7, 9 e 10).
Itens, preço, custo, estoque e caixa ficam na venda e no adiantamento; o pedido guarda o
número, a referência do canal, o retrato do cliente e da entrega e o ciclo de estados.
Migration `20261214120000_online_orders`. RLS por `company_id` nas duas tabelas.

`online_orders`:

| Coluna | Tipo | Regras |
| --- | --- | --- |
| id | uuid | PK |
| company_id | uuid | FK `companies` |
| sale_id | uuid | FK `sales`, único (1:1) |
| integration_client_id | uuid? | FK `integration_clients` (SET NULL): a credencial que criou; o canal só consulta e cancela os próprios pedidos |
| channel | enum `IntegrationChannel` | `site` |
| number | integer | único por empresa, a partir de 1001 (D16); `CHECK` > 1000 |
| external_reference | text | único por empresa e canal; corrida entre duas criações com a mesma referência dá uma recusa `ORDER_ALREADY_EXISTS` |
| status | enum `OnlineOrderStatus` | `awaiting_payment`, `paid`, `payment_failed`, `preparing`, `shipped`, `delivered`, `cancelled` (ADR-0012). `payment_failed` fica para o gateway |
| customer_name / customer_email / customer_whatsapp | text | retrato no momento do pedido; e-mail em minúsculas, WhatsApp só dígitos |
| customer_cpf | text? | opcional, 11 dígitos com verificador válido (`CHECK` de formato) |
| shipping_cep | text | 8 dígitos (`CHECK`), dentro de uma faixa de `delivery_areas`, senão `DELIVERY_AREA_NOT_SERVED` |
| shipping_street / shipping_number / shipping_complement? / shipping_district / shipping_city / shipping_state | text | endereço de entrega; UF em maiúsculas |
| is_gift | boolean | default false. Presente sem custo, com caixa sem preço (D41). Migration `20261223120000_site_order_extras` |
| gift_message | text? | mensagem do cartão, 1 a 200 caracteres, só com `is_gift` (`CHECK`). Aparece para a equipe; não volta ao canal nem vai para a auditoria |
| delivery_min_days / delivery_max_days | integer? | prazo prometido na criação, em dias úteis após o pagamento. Com item por encomenda, o máximo é 15 (D19), ou o da empresa se for maior. Não muda quando a mercadoria chega nem quando a configuração muda. Nulos só nos pedidos anteriores à migration, que calculam o prazo na leitura |
| expires_at | timestamp? | até quando espera o pagamento (`site_reservation_minutes`); nulo depois de pago ou cancelado |
| paid_at / preparing_at / shipped_at / delivered_at / cancelled_at | timestamp? | data de cada estado |
| cancel_reason | text? | motivo do cancelamento |
| created_at / updated_at | timestamp | |

`online_order_status_changes` (imutável: o papel da aplicação só lê e insere): `from_status`
(nulo na criação), `to_status`, `actor` (`channel`, `staff`, `system`), `changed_by` (usuário,
quando é a equipe), `reason`, `created_at`.

Correspondência com a venda (ADR-0012, item 6):
- criação pelo canal: `SiteSalesService.place` (preço do ERP, reserva com validade, item por
  encomenda sem reserva); cliente achado por e-mail, depois WhatsApp, ou criado sem
  consentimento de marketing. Com `marketingConsent: true` no pedido, grava o aceite com origem
  `site` e auditoria `customer.marketing_consent_granted`, salvo se já houver um vigente;
  `false` ou ausente não altera nada;
- `paid`: a equipe registra o pagamento recebido no valor total (D17), crédito de adiantamento
  (`customer_advance`), a reserva deixa de expirar;
- `preparing`: sem efeito financeiro;
- `shipped`: `SalesService.confirm` (receita, CMV, baixa da reserva, consumo do adiantamento);
  recusado com item `on_order` (`ORDER_ITEMS_PENDING`);
- `delivered`: só registro;
- `cancelled`: pelo canal só sem pagamento (`ORDER_CANCEL_NOT_ALLOWED`); pela equipe antes de
  `delivered`, com `SalesService.cancel` (devolve estoque e reembolsa o adiantamento);
- expiração preguiçosa: pedido não pago e vencido é cancelado (`actor` `system`) na próxima
  leitura ou escrita que passa por ele, inclusive a lista da equipe. Desde o PR-H, o job
  agendado também cancela os vencidos (`EventDispatcherService`), sem depender de leitura.

**Encomenda (Fase 3, PR-G; ADR-0005, itens 3 a 5; ADR-0022, itens 5, 7 e 8; D19):** com o
pedido pago (`paid` ou `preparing`), a equipe liga o item `on_order` a um item de compra aberta
do mesmo produto (`sale_items.purchase_item_id`; kit montado na hora não é comprado) ou reserva
direto do estoque, se houver unidade livre. O recebimento da compra ligada reserva a mercadoria
para o pedido, sem validade, e o item passa a `reserved`; com todos os itens reservados, o
pedido pode ir para `shipped`. Prazo máximo da encomenda: 15 dias úteis (segunda a sexta, sem
feriados) a partir do pagamento; vencido, o pedido aparece como atrasado na lista de pedidos e
no relatório de obrigações (`backorderDueAt`, `backorderOverdue`, `overdueBackorders`), e a
equipe pode cancelar com reembolso integral. Auditoria: `online_order.backorder_linked`,
`online_order.backorder_reserved`. Rotas: `GET /orders/:id/backorders` (`view_sales`),
`POST /orders/:id/items/:saleItemId/link` e `.../reserve` (`manage_sales`).

A venda de um pedido online não é reservada, confirmada nem cancelada pelas rotas de venda
(`SITE_SALE_LOCKED`); a devolução continua pela venda. Auditoria: `online_order.created`,
`online_order.status_changed`.

**API do canal:** `POST /storefront/orders` (`orders:write`, `Idempotency-Key` obrigatório),
`GET /storefront/orders/:number` (`orders:read`) e `POST /storefront/orders/:number/cancel`
(`orders:write`), com contratos `storefrontCreateOrderRequestSchema` e `storefrontOrderSchema`
(sem custo, margem nem dados do cliente na resposta).

**API da equipe:** `GET /orders` (`view_sales`; filtro `status`, paginação e contagem por
estado), `GET /orders/:id`, `POST /orders/:id/payments`, `POST /orders/:id/status`
(`preparing`, `shipped`, `delivered`) e `POST /orders/:id/cancel` (`manage_sales`, com
idempotência).

### `outbox_events` (Fase 3, PR-H)
Eventos para o site (ADR-0013; ADR-0023), migration `20261216120000_outbox_events`. Gravados na
mesma transação da mudança; o job agendado (`GET /jobs/dispatch`, Vercel Cron) envia por
webhook assinado. RLS `tenant_isolation`; o papel `erp_mafa_app` tem `SELECT`, `INSERT` e
`UPDATE` (sem `DELETE`).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | é também o id do evento no envelope e no cabeçalho `x-mafa-event-id` |
| company_id | uuid FK → companies | |
| integration_client_id | uuid FK → integration_clients | destino (D21) |
| type / version | text / int | `order.status_changed` ou `catalog.updated`, versão 1 |
| payload | jsonb | só o `data` do envelope: ids e estado, sem dados do cliente, custo ou margem |
| dedupe_key | text? | `catalog:<productId>`; único entre os pendentes do mesmo destino (coalescência) |
| status | enum `OutboxEventStatus` | `pending`, `delivered`, `failed` (depois de 10 tentativas), `discarded` (destino revogado ou sem webhook) |
| attempts | int | tentativas feitas; CHECK ≥ 0 |
| next_attempt_at | timestamp | próxima tentativa; no envio, concessão de 5 minutos |
| last_attempt_at / last_status_code / last_error | — | resultado da última tentativa |
| delivered_at / failed_at / created_at | timestamp | `created_at` é o `occurredAt` do envelope |

Índices: `(company_id, status, next_attempt_at)`, `(company_id, status, created_at)` e o
único parcial `(integration_client_id, dedupe_key) WHERE status = 'pending'`.

Funções e gatilho: `enqueue_catalog_updated(company, product)` grava `catalog.updated` para cada
credencial ativa com webhook e `catalog:read` (sem `app.current_company_id`, não grava nada);
o gatilho `stock_balances_catalog_event` chama a função quando `quantity_available` cruza o
zero, para a variação e para os kits montados na hora que a usam.

Origem dos eventos: mudança de estado do pedido online (inclusive a expiração); produto,
variação, publicação, fotos, preço e promoção; ficha olfativa aprovada, ou alterada quando já
estava aprovada, termo olfativo renomeado e liberação das referências ligada ou desligada, só
para fichas que estão no site (Fase 5, PR-B); saldo cruzando o zero; início e fim de promoção
agendada, avisados pelo job (`product_promotions.start_notified_at` e `end_notified_at`,
migration `20261216130000_promotion_notifications`, só nas últimas 24 horas).

Rotas da equipe (`manage_integrations`): `GET /integrations/events` (filtro `status`,
paginação, contagem por estado) e `POST /integrations/events/:id/retry` (só `failed`; volta a
`pending` com tentativas zeradas, ou `discarded` se já houver pendente do mesmo assunto).
Auditoria: `outbox_event.retried`.

### `payment_provider_accounts`, `external_payments` e `payment_notifications` (Fase 4, PR-B e PR-C)
Pagamento online pelo provedor (ADR-0007; plano da Fase 4, D23 a D31), migration
`20261218120000_external_payments`; segredos, inbox e estorno avisado (ADR-0024) na migration
`20261222120000_infinitepay_notifications`. RLS `tenant_isolation` nas três;
o papel `erp_mafa_app` tem `SELECT`, `INSERT` e `UPDATE` (sem `DELETE`).

**`payment_provider_accounts`**: provedor configurado por empresa (D23: um só ativo).

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | único com `provider` |
| provider | enum `PaymentProviderId` | `infinitepay`; `fake` só nos testes (o adaptador falso não existe em produção) |
| payment_method_id | uuid FK → payment_methods | forma ligada à conta "a liquidar" do provedor, onde o adiantamento entra |
| settlement_account_id | uuid FK → financial_accounts | conta do banco que recebe a liquidação; diferente da conta "a liquidar" |
| fee_schedule | jsonb | tabela contratada (D27): `{ pix: { rate, fixed }, credit_card: { "1": { rate, fixed }, … } }`, `rate` em %; usada quando o provedor não informa a tarifa |
| max_installments | int | até quantas parcelas a loja paga a taxa (D28: 6); CHECK entre 1 e 12; `fee_schedule` precisa ter a taxa de cada uma |
| handle | text? | InfiniteTag da conta, sem o `$` |
| api_key | text? | **segredo**: chave da API do provedor; nunca sai em resposta, auditoria ou log |
| webhook_token | text? | **segredo**: token no endereço do aviso, gerado pelo ERP (D25) |
| active | bool | |
| created_at / updated_at | timestamp | |

**`external_payments`**: uma cobrança no provedor para um pedido online. O estado vem sempre
da consulta ao provedor, nunca do conteúdo de um aviso.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | |
| provider | enum `PaymentProviderId` | |
| online_order_id | uuid FK → online_orders | |
| sale_id | uuid | venda do pedido |
| external_id | text? | id da cobrança no provedor (InfinitePay: o `order_nsu`, `<número do pedido>-<início do id da cobrança>`); único com `company_id` e `provider` |
| checkout_url | text? | página de pagamento entregue ao site |
| status | enum `ExternalPaymentStatus` | `pending`, `approved`, `refused`, `expired`, `refunded`, `partially_refunded`, `chargeback`; no máximo uma `pending` por pedido (índice único parcial) |
| method / installments | enum `ExternalPaymentMethod`? / int? | `pix` ou `credit_card`, parcelas (CHECK entre 1 e 12) |
| amount | numeric(14,2) | valor cobrado: o total em aberto do pedido |
| paid_amount | numeric(14,2)? | valor pago, segundo o provedor; passa de `amount` quando a taxa do parcelamento é do cliente |
| fee_amount / fee_estimated | numeric(14,2)? / bool | tarifa; `fee_estimated` quando veio da tabela, não do provedor (D27) |
| net_amount | numeric(14,2)? | cobrado menos tarifa; valor da liquidação |
| refunded_amount | numeric(14,2) | estornado, segundo o provedor |
| divergence | text? | por que a aprovação não confirmou o pedido: `amount_mismatch`, `order_expired`, `order_not_payable`, `invalid_fee` |
| last_error | text? | falha ao criar a cobrança |
| provider_data | jsonb? | dados do provedor para a consulta (InfinitePay: `assuredInstallments` na criação; `slug` e `transactionNsu` só depois de confirmados pela consulta) |
| expires_at | timestamp? | vence junto com a reserva do pedido (D31) |
| approved_at / settled_at | timestamp? | no Pix da InfinitePay, a liquidação é na aprovação; no cartão, no aviso `settled` |
| refund_notified_at | timestamp? | o provedor avisou um estorno, ou a equipe confirmou o que fez no app; conferir com o reembolso do ERP (D26) |
| advance_movement_id | uuid? único | crédito do adiantamento gerado (uma vez só) |
| settlement_transfer_id | uuid? único | transferência da liquidação (uma vez só) |
| created_at / updated_at | timestamp | |

Índices: `(company_id, online_order_id)`, `(company_id, status)` e o único parcial
`(online_order_id) WHERE status = 'pending'`. CHECK: valores não negativos e `amount` > 0.

**`payment_notifications`**: inbox dos avisos do provedor. Não guarda os valores recebidos,
que podem ter dado pessoal.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK → companies | único com `provider` e `body_hash` |
| provider | enum `PaymentProviderId` | |
| external_payment_id | uuid? FK → external_payments | nulo quando a cobrança não foi achada |
| body_hash | text | SHA-256 do corpo; o aviso repetido só soma em `attempts` |
| event | text? | `paid`, `settled` ou `refunded`; nulo quando o aviso não informa |
| fields | text[] | nomes dos campos recebidos |
| status | enum `PaymentNotificationStatus` | `received`, `processed`, `ignored` (sem cobrança), `failed` (consulta não confirmou ou formato não reconhecido; o provedor reenvia) |
| attempts / last_error | int / text? | |
| received_at / processed_at | timestamp / timestamp? | |

Efeitos no financeiro: a aprovação conferida cria o crédito do adiantamento na conta da forma
do provedor (origem `customer_advance`, líquido da tarifa) e leva o pedido a `paid`; a
liquidação gera uma `transfers` da conta "a liquidar" para `settlement_account_id`, sem receita
nem despesa. Auditoria: `payment_provider.configured`, `external_payment.approved`,
`external_payment.divergence`, `external_payment.status_changed`,
`external_payment.refund_notified` e `external_payment.refund_confirmed` (equipe).
O reembolso sai da conta onde o dinheiro está: "a liquidar" antes da liquidação e
`settlement_account_id` depois (ADR-0014, item 4). A liquidação transfere o líquido menos o que
já foi reembolsado.

## Infraestrutura

### `rate_limit_buckets`
Contadores do limite de requisições (ADR-0016, decisão D4 da Fase 1). É infraestrutura, não
registro operacional: **sem `company_id` e sem RLS**, e sem dado pessoal, porque a chave
guarda só um hash. Criada pela migration `20261201130000_rate_limit_buckets`.

| Coluna | Tipo | Notas |
|---|---|---|
| key | text | `<regra>:<sha256 truncado do valor>`, como `login:account:…`, `login:ip:…` e `refresh:ip:…` |
| window_start | timestamp | início da janela fixa de 60 s |
| count | integer | incrementado por `INSERT ... ON CONFLICT DO UPDATE`, atômico entre instâncias |

PK `(key, window_start)`; índice em `window_start`. Janelas com mais de 1 hora são apagadas
de vez em quando pela própria API.

## Banco do site (`apps/storefront`)

Banco **separado** do ERP (ADR-0015), com projeto próprio no Neon e migrations em
`apps/storefront/prisma/migrations`. Nunca recebe a URL nem o papel do banco do ERP.

### `schema_info`
Tabela técnica de versão do esquema do site, criada pela migration `20261204120000_init`.
Sem dado de negócio nem pessoal. A sacola fica no navegador (D40); a conta do consumidor
(ADR-0017) chega no PR-F da Fase 5.

| Coluna | Tipo | Notas |
|---|---|---|
| key | text | PK; hoje só `fase` |
| value | text | valor da chave (`1` na Fase 1) |
| updated_at | timestamp | padrão `now()` |

### `webhook_inbox`
Inbox dos avisos do ERP (ADR-0025, item 27), criada pela migration
`20261224120000_webhook_inbox`. Guarda só o id e o tipo do aviso, nunca o conteúdo, a
assinatura ou o segredo. Avisos concluídos há mais de 30 dias são apagados aos poucos pela
própria rota.

| Coluna | Tipo | Notas |
|---|---|---|
| event_id | uuid | PK; o id do evento no ERP, então um reenvio cai na mesma linha |
| type | text | `catalog.updated` ou `order.status_changed` |
| attempts | integer | quantas vezes o aviso chegou |
| received_at | timestamptz | primeira chegada |
| completed_at | timestamptz? | preenchido só depois do efeito; nulo = o próximo envio tenta de novo |

Índice: `(completed_at)`.

### `orders`
Pedido feito no site (ADR-0025, itens 16 a 18), criado pela migration `20261227120000_orders`.
O ERP é a fonte do estado: esta tabela é uma cópia para a página e os e-mails. **Nunca** guarda
nome, WhatsApp, endereço, CPF ou mensagem do cartão.

| Coluna | Tipo | Notas |
|---|---|---|
| id | uuid | PK; é o `externalReference` e a `Idempotency-Key` no ERP, derivado do conteúdo do envio |
| number | integer? | número no ERP; nulo enquanto ele não respondeu |
| email | text? | único dado pessoal; apagado quando o link vence |
| status | order_status | `creating` (só do site) mais os estados do ERP |
| items | jsonb | nome, detalhe, slug, variação, quantidade e preço na compra |
| total | numeric(14,2) | valor devolvido pelo ERP |
| link_version | integer | sobe ao trocar o link |
| link_token_hash | text | único; SHA-256 do token. O token não é guardado |
| created_at, expires_at | timestamptz | criação e fim da reserva |
| paid_at, shipped_at, delivered_at, cancelled_at | timestamptz? | datas da linha do tempo |
| synced_at | timestamptz? | última consulta ao ERP que valeu; uma mais antiga não a desfaz |
| returned_at | timestamptz? | última volta da página de pagamento; não quer dizer pago |
| under_review | boolean | o ERP recebeu um pagamento que a loja precisa conferir |

Índice: `(email, status)`. O link e o e-mail duram até 90 dias depois da entrega ou do
cancelamento. Linha `creating` com mais de 1 dia é apagada. A limpeza roda nos avisos de pedido.

### `payment_returns`
Volta da página de pagamento (ADR-0025, itens 13 e 14). O identificador abre o pedido uma vez só.

| Coluna | Tipo | Notas |
|---|---|---|
| token_hash | text | PK; só o hash |
| order_id | uuid | FK `orders`, apaga junto |
| sequence | integer | única por pedido |
| created_at, used_at | timestamptz | `used_at` preenchido no primeiro uso |

### `order_emails`
Um e-mail por pedido e estado (ADR-0025, item 3). Não guarda o endereço nem o texto.

| Coluna | Tipo | Notas |
|---|---|---|
| order_id, kind | uuid, text | PK composta; `recebido`, `pago`, `enviado`, `entregue` ou `cancelado` |
| first_try_at | timestamptz | novas tentativas por até 23 horas |
| claimed_at | timestamptz | impede dois envios ao mesmo tempo |
| attempts | integer | tentativas |
| sent_at | timestamptz? | nulo = ainda não saiu |

### `rate_limits`
Limites contra abuso (ADR-0025, itens 22 e 23; D42).

| Coluna | Tipo | Notas |
|---|---|---|
| key | text | PK; HMAC do uso com o IP. O IP não fica legível |
| count | integer | usos na janela |
| expires_at | timestamptz | fim da janela; a linha é apagada depois |

Índice: `(expires_at)`.
