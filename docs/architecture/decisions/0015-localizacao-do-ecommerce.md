# ADR-0015 — E-commerce como app do monorepo, com deploy, banco e domínio próprios

## Status
Aceito (01/12/2026), aprovado pelo proprietário na Fase 0. Nada foi implementado.

## Contexto
O ADR-0008 decide que o e-commerce e o ERP são aplicações independentes e que o e-commerce
nunca acessa o banco do ERP. Faltava decidir onde o código do e-commerce vive.

O repositório já publica duas aplicações independentes a partir do mesmo código:
`erp-mafa-api` e `erp-mafa-web`, dois projetos no Vercel com deploy pela integração do
GitHub. Os dois compartilham pacotes (`packages/shared-types`, `packages/design-tokens`).

O protótipo validado do site (V18) está fora do repositório, em uma pasta própria do
proprietário. Ele é uma página única em React com dados simulados e não é código de
produção.

## Problema
Com o e-commerce em outro repositório, os contratos da API de canal precisam ser copiados
ou publicados como pacote, e uma mudança de contrato só aparece quebrada em produção. Com
o e-commerce no mesmo repositório sem regras claras, ele pode acabar importando código ou
credenciais do ERP.

## Decisão
1. O e-commerce é um app novo em `apps/storefront` (Next.js), neste monorepo.
2. Ele tem **projeto próprio no Vercel**, com build só quando o app ou os contratos mudam,
   e domínio próprio (`mafastore.com.br`).
3. Ele tem **banco próprio** (outro banco no Neon, ou outro projeto) com credencial
   própria. O projeto do site nunca recebe nenhuma variável de ambiente do banco do ERP.
4. Os contratos da API de canal ficam num pacote compartilhado
   (`packages/storefront-contracts`), usado pela API e pelo site. Uma mudança de contrato
   quebra o CI dos dois no mesmo PR.
5. O site **não** importa nada de `apps/api`, `apps/web` nem `packages/ui`. Ele tem
   identidade visual própria e o próprio pacote de design.
6. `apps/storefront/AGENTS.md` traz as regras do site:
   - só a API de canal;
   - credenciais só no servidor;
   - LGPD (ADR-0017);
   - nunca o banco do ERP.
7. O código do protótipo entra como referência em `apps/storefront/prototype/` na Fase 1,
   sem build, prints, zips nem scripts de teste. Os dados do catálogo do protótipo viram a
   carga inicial da Fase 2.

## Alternativas consideradas
- **Repositório separado.** Independência total de acesso, mas duplica CI e configuração e
  permite que os contratos divirjam. Rejeitada.
- **Rotas do site dentro de `apps/web`.** Mistura o site público com o sistema interno,
  compartilha sessão e deploy. Rejeitada.

## Consequências positivas
- Contratos verificados em tempo de compilação nos dois lados.
- O CI, o lint e o `docker compose` existentes servem também ao site.
- Testes de ponta a ponta sobem ERP e site juntos.

## Consequências negativas
- O repositório cresce e o CI fica mais longo. Mitigação: filtros do Turborepo e build
  condicional no Vercel.
- O isolamento entre site e ERP depende de regra de importação e de variáveis de ambiente,
  não da fronteira do repositório. Mitigação: regra de lint de importações e revisão no PR.

## Dependências
- ADR-0008 (API de canal) e ADR-0016 (ambientes).

## Pontos pendentes
- **Aprovado:** tudo acima.
- **Depende de ação do proprietário:** criar o projeto do site no Vercel e o banco no Neon,
  ou conceder acesso para isso.
- **Depende de decisão técnica na Fase 1:**
  - nome final do pacote de contratos;
  - ferramenta de acesso ao banco do site.

## Critérios de validação
- `apps/storefront` compila e passa no CI junto com os demais apps.
- O projeto do site no Vercel não tem nenhuma variável de ambiente do banco do ERP.
- Uma mudança incompatível em `packages/storefront-contracts` quebra o CI da API e do site
  no mesmo PR.
- Uma regra de lint falha se o site importar de `apps/api`, `apps/web` ou `packages/ui`.
