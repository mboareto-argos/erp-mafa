# @erp-mafa/storefront

E-commerce da MAFA Store (ADR-0015). Na Fase 1, só a fundação:

- página "em construção", fora dos buscadores;
- `GET /api/diagnostico`: confere, no servidor, a API de canal do ERP (`/storefront/ping`)
  e o banco do site. Responde só com estados (`ok`, `erro`, `nao_configurado`);
- banco próprio via Prisma (`prisma/`), ainda sem tabelas de negócio;
- `prototype/`: código do protótipo V18, só como referência.

Regras em [`AGENTS.md`](./AGENTS.md). Variáveis em [`.env.example`](./.env.example).
Projeto no Vercel: `docs/operations/runbook.md`, seção "Site (apps/storefront)".
