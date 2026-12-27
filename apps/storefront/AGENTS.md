# AGENTS.md — MAFA Store (e-commerce)

App público do e-commerce da MAFA Store. É independente do ERP (ADR-0015). Leia antes de
mexer aqui:

- `docs/architecture/decisions/0015-*.md`: e-commerce como app do monorepo;
- `docs/architecture/decisions/0008-*.md`: API de canal;
- `docs/architecture/decisions/0017-*.md`: conta do consumidor e LGPD;
- `docs/architecture/ecommerce-integration.md`: fases e critérios de aceite.

## Regras que nunca podem ser quebradas
1. **Só a API de canal.** Tudo o que vem do ERP passa por `/api/v1/storefront/*`, com os
   tipos e esquemas de `@erp-mafa/storefront-contracts`. Toda resposta do ERP é validada
   pelo esquema do contrato antes de ser usada.
2. **Nunca o banco do ERP.** O site tem banco próprio (`STOREFRONT_DATABASE_URL`). Este
   projeto nunca recebe `DATABASE_URL`/`DIRECT_URL` do ERP, nem no Vercel nem no `.env`.
3. **Nada importado do ERP.** Proibido importar de `apps/api`, `apps/web`, `packages/ui` ou
   de outro pacote `@erp-mafa/*` além dos contratos. A regra `no-restricted-imports` do
   ESLint quebra o CI se isso acontecer.
4. **Credenciais só no servidor.** A credencial de canal (`STOREFRONT_API_CREDENTIAL`) e o
   segredo de bypass são lidos só em `src/lib/server/*`, que começa com
   `import 'server-only'`. Nunca use `NEXT_PUBLIC_` para segredo. O CI confere o bundle do
   navegador (`pnpm check:bundle`).
5. **LGPD (ADR-0017).** Dado pessoal do consumidor só com finalidade declarada,
   consentimento separado para marketing e nada de dado pessoal em log.
6. **Rotas do site com efeito no ERP** (pedido, pagamento) sempre enviam
   `Idempotency-Key`. A API recusa sem ela.
7. **O preço e a disponibilidade vêm do ERP.** O site nunca calcula custo, margem nem
   saldo exato de estoque, e nunca exibe esses dados.

## Comandos
- `pnpm --filter @erp-mafa/storefront dev`: porta 3002;
- `pnpm --filter @erp-mafa/storefront test`: Vitest. Os testes de pedido precisam de
  `STOREFRONT_TEST_DATABASE_URL` (runbook, "Ver o site no ambiente local");
- `pnpm --filter @erp-mafa/storefront exec eslint src`: lint, incluindo a regra de
  importação;
- `pnpm --filter @erp-mafa/storefront build`, depois `check:bundle` com uma credencial falsa.

## Protótipo
`prototype/` é a referência visual e de conteúdo do protótipo V18, aprovado pelo
proprietário. Não compila, não passa por lint e não é importado pelo app. Reescreva a partir
dele em componentes do app, nunca importe direto.
