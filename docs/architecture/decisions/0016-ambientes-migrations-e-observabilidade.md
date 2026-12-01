# ADR-0016 — Ambientes, migrations e observabilidade

## Status
Aceito (01/12/2026), aprovado pelo proprietário na Fase 0. As pendências de informação
(plano do Vercel e domínio da API) foram resolvidas no mesmo dia. Nada foi implementado.

## Contexto
Verificado na Fase 0:
- **Deploy:** o ERP tem dois projetos no Vercel (`erp-mafa-api` e `erp-mafa-web`), com
  deploy de produção pelo `main` e de prévia por branch e PR. As URLs de deploy exigem login
  do Vercel (Deployment Protection).
- **Plano e domínio** (informados pelo proprietário em 01/12/2026): a conta é Vercel **Pro**,
  e o domínio de produção da API é `https://erp-mafa-api.vercel.app`, que responde sem login
  do Vercel.
- **Regiões:** a entrada passa pela borda de São Paulo (`gru1`), mas a função da API executa
  em `iad1` (Washington), segundo o cabeçalho `x-vercel-id`. A região do banco no Neon não
  foi verificada.
- **Banco:** Neon (Postgres). Hoje existem só o banco de produção e o banco local do
  `docker compose`.
- **Migrations:** o runbook diz que as migrations de produção são aplicadas à mão, antes do
  merge, com uma branch de backup no Neon.
- **Observabilidade:** a API só usa o `Logger` do Nest no filtro de erro. Não há log
  estruturado, id de correlação nem monitoramento de erros.

A integração com o e-commerce traz dezenas de migrations, um site público e chamadas entre
sistemas. Sem homologação e sem rastreamento, o primeiro teste real dessas mudanças seria em
produção.

## Problema
O ERP já está em uso pela MAFA. Cada fase da integração precisa ser validada num ambiente
igual ao de produção, com dados realistas, antes de chegar à loja. Os erros entre site e ERP
precisam ser rastreáveis de ponta a ponta.

## Decisão
1. **Três ambientes:** local (`docker compose`), homologação e produção.
2. **Homologação:**
   - uma branch do Neon criada a partir de produção;
   - dados pessoais de clientes anonimizados antes do uso;
   - o deploy de prévia da API e do web e o projeto do site apontam para ela;
   - acesso por domínio próprio ou token de bypass do Vercel, nunca pela URL protegida.
3. **Migrations:**
   - toda migration da integração é aditiva;
   - é aplicada primeiro na homologação e passa pelo CI e pela revisão da fase;
   - só depois vai para produção, sempre antes do código, conforme o runbook atual.
   Automatizar a aplicação no pipeline é um objetivo da Fase 1, desde que mantenha essa ordem.
4. **Observabilidade:**
   - log estruturado em JSON com id de correlação;
   - o id é recebido do site no cabeçalho `X-Request-Id` ou gerado na API, e devolvido na
     resposta;
   - monitoramento de erros com alerta para erros 5xx e eventos da outbox que falharem;
   - nada de dados pessoais, segredos ou tokens nos logs.
5. **Job agendado:** Vercel Cron, disponível no plano Pro com execução a cada minuto
   (conforme os limites publicados pelo Vercel), chamando uma rota interna protegida por
   segredo.
6. **Segredos:** cada ambiente tem os próprios segredos e credenciais de canal. Nenhum
   segredo de produção é usado em homologação.

## Alternativas consideradas
- **Só local e produção.** É o que existe hoje, mas não comporta mudanças de banco nessa
  escala. Rejeitada.
- **Homologação com banco vazio.** Mais simples, mas não revela problemas de dados reais
  (vendas antigas sem `confirmed_at`, produtos sem variação). Rejeitada.
- **Plataforma completa de observabilidade desde já.** Adiada: log estruturado e um
  monitor de erros bastam para a escala atual.

## Consequências positivas
- Cada fase é revisada com dados reais sem tocar a produção.
- Um erro do site pode ser seguido até o ERP pelo id de correlação.
- O caminho de volta de cada migration é testado antes de produção.

## Consequências negativas
- Custo e manutenção de uma branch de banco e de deploys extras.
- A anonimização precisa ser mantida quando novas tabelas com dados pessoais surgirem.

## Dependências
- Nenhuma. É pré-requisito da Fase 1 e de todas as fases com migration.

## Pontos pendentes
- **Aprovado:** os três ambientes, a homologação com dados anonimizados, a ordem das
  migrations, o log com correlação e o monitoramento de erros.
- **Resolvido em 01/12/2026:**
  - plano Vercel Pro;
  - domínio de produção da API (`erp-mafa-api.vercel.app`);
  - a branch de homologação no Neon é criada pelo proprietário, seguindo o passo a passo
    da Fase 1;
  - o projeto do site no Vercel é criado na Fase 1, depois que `apps/storefront` existir.
- **Para analisar na Fase 1:** a função da API executar em `iad1`, com usuários no Brasil.
  A região do banco no Neon define se vale mudar a região da função.
- **Depende de decisão técnica na Fase 1:** a ferramenta de monitoramento de erros e o
  formato do log.

## Critérios de validação
- Existe homologação com a mesma versão de schema da produção, sem dados pessoais reais.
- Um deploy de prévia do ERP atende pelo domínio de homologação sem login do Vercel.
- Uma requisição do site com `X-Request-Id` aparece com o mesmo id em todos os logs da API
  que ela gerou.
- Um erro 5xx forçado em homologação gera alerta.
- O runbook descreve como aplicar e reverter uma migration em homologação e em produção.
