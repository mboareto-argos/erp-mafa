# @erp-mafa/storefront

E-commerce da MAFA Store (ADR-0015). Hoje é a vitrine (Fase 5, PR-C), ainda sem compra e fora
dos buscadores.

| Rota | O que faz |
| --- | --- |
| `/`, `/catalogo`, `/produto/[slug]`, `/ajuda` | vitrine, com dados da API de canal do ERP |
| `POST /api/webhooks/erp` | recebe os avisos assinados do ERP e renova o cache |
| `GET /api/diagnostico` | confere a API do ERP e o banco do site; responde só com estados |

Onde fica cada coisa:

- `src/lib/server/`: tudo que usa segredo ou fala com o ERP. `catalog.ts` é a única porta das
  páginas para o catálogo; `erp-api.ts` valida cada resposta pelo contrato; `read-through.ts`
  explica o cache (ADR-0025, itens 24 e 25);
- `src/lib/catalog/`: busca, filtros, relacionados e palco, sem rede e com testes;
- `src/lib/site.ts`: a chave `INDEXING_ENABLED`, que libera os buscadores no lançamento (D45);
- `prisma/`: banco próprio. Hoje, a versão do esquema e a inbox dos avisos;
- `prototype/`: código do protótipo V18, só como referência. Nunca é importado.

Regras em [`AGENTS.md`](./AGENTS.md). Variáveis em [`.env.example`](./.env.example).
Projeto no Vercel, avisos e ambiente local: `docs/operations/runbook.md`, seção
"Site (apps/storefront)".
