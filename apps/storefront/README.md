# @erp-mafa/storefront

E-commerce da MAFA Store (ADR-0015). Hoje tem a vitrine e a compra (Fase 5, PR-C e PR-D),
fora dos buscadores. A compra só abre com `CHECKOUT_ENABLED=true`.

| Rota | O que faz |
| --- | --- |
| `/`, `/catalogo`, `/produto/[slug]`, `/ajuda` | vitrine, com dados da API de canal do ERP |
| `/sacola`, `/checkout` | compra sem conta; 404 com a compra fechada |
| `/pagamento/volta/[token]` | volta da InfinitePay: confere no ERP e abre o pedido |
| `/acompanhar#<token>`, `/pedido/[id]` | troca o link secreto por um cookie e mostra o pedido |
| `POST /api/webhooks/erp` | recebe os avisos assinados do ERP, renova o cache e atualiza o pedido |
| `GET /api/diagnostico` | confere a API do ERP e o banco do site; responde só com estados |

Onde fica cada coisa:

- `src/lib/server/`: tudo que usa segredo ou fala com o ERP. `catalog.ts` é a única porta das
  páginas para o catálogo; `erp-api.ts` valida cada resposta pelo contrato; `read-through.ts`
  explica o cache (ADR-0025, itens 24 e 25);
- `src/lib/catalog/`: busca, filtros, relacionados e palco, sem rede e com testes;
- `src/lib/site.ts`: a chave `INDEXING_ENABLED`, que libera os buscadores no lançamento (D45);
- `src/lib/server/orders.ts`: criação, estado, link e volta do pedido; `order-email.ts` envia os
  e-mails; `rate-limit.ts` guarda os limites contra abuso;
- `prisma/`: banco próprio. Pedidos sem nome, endereço, WhatsApp nem CPF (ADR-0025);
- `prototype/`: código do protótipo V18, só como referência. Nunca é importado.

Regras em [`AGENTS.md`](./AGENTS.md). Variáveis em [`.env.example`](./.env.example).
Projeto no Vercel, avisos e ambiente local: `docs/operations/runbook.md`, seção
"Site (apps/storefront)".
