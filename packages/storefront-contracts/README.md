# @erp-mafa/storefront-contracts

Contratos da API de canal (`/api/v1/storefront`) entre o ERP e o e-commerce (ADR-0008 e
ADR-0015): escopos, formato da credencial e esquemas Zod das respostas.

- Usado pela API (`apps/api`), que valida a própria resposta com o esquema, e pelo site
  (`apps/storefront`).
- É o **único** código compartilhado entre o ERP e o site. Não coloque aqui tipos internos
  do ERP: custo, margem, fornecedor, saldo exato e afins nunca saem pela porta de canal.
- Compilado para `dist/` (CommonJS e `.d.ts`) no `pnpm install` e no `build`.
