# Runbook operacional

> A ser preenchido conforme a infraestrutura for definida (seção 14.3 do Documento de Negócio
> e seção 3.2 de docs/architecture/overview.md).

## Pendências para preencher antes do primeiro deploy em produção
- [x] Como rodar migrations em produção (Release automatizado, ADR-0020)
- [ ] Como restaurar um backup
- [ ] Como escalar filas (BullMQ) em caso de acúmulo
- [ ] Contatos e escalonamento em caso de incidente
- [ ] Checklist de deploy
# Operação do banco com RLS

## Credenciais

O runtime da API deve usar `DATABASE_URL` com o papel `erp_mafa_app`, que não
tem `BYPASSRLS`. `DIRECT_URL` é administrativa e só pode ser usada por Prisma
Migrate e manutenção controlada; nunca pelo processo da API.

Em ambientes novos, criar o papel antes do primeiro deploy, com senha própria
do ambiente e privilégios equivalentes aos da migration
`20260805130000_add_row_level_security`. Não reutilizar a senha local.

## Diagnóstico de isolamento

Toda requisição autenticada abre uma transação e configura
`app.current_company_id` localmente. Consultas sem esse contexto não retornam
linhas operacionais. Para validar após um deploy, executar:

```bash
pnpm --filter @erp-mafa/api test:integration
```

O cenário `rls-database-enforcement.integration-spec.ts` comprova a política no
PostgreSQL sem depender apenas do filtro da aplicação.

## Release automatizado (ADR-0020)

Migrations, seed e publicação são feitos pelo workflow **Release** do GitHub Actions. O
proprietário só revisa o PR, testa a homologação e aprova a produção.

### No dia a dia

1. O PR é revisado e aprovado, e o merge vai para a `main`.
2. Depois do CI verde, o **Release** roda sozinho o job *Homologação*:
   - confere o banco;
   - faz backup;
   - aplica as migrations e o seed;
   - atualiza a branch `homologacao`;
   - espera o Vercel publicar e confere o diagnóstico do site.
3. Teste a homologação. Para liberar a produção, abra **GitHub → Actions → Release → a
   execução → Review deployments**, marque `producao` e clique em **Approve and deploy**. O
   job *Produção* faz o mesmo no banco de produção e só então avança a branch `producao`,
   que o Vercel publica.
4. Se algum passo falhar, a execução fica vermelha e o código não avança. O backup do Neon
   (`backup-<ambiente>-<data>-<commit>`), feito quando há migration pendente, fica disponível
   para voltar atrás.

**Banco do site não respondeu.** O banco do site dorme sem uso. O passo *Migrations do site*
espera ele acordar por até dois minutos (`scripts/release/wait-database.sh`). Se mesmo assim
falhar, nada foi publicado naquele ambiente:

1. Abra `/api/diagnostico` do site do ambiente e veja se `banco` está `ok`. Se não estiver,
   confira no painel do Neon se o projeto do site está ativo e dentro do limite.
2. Em **Actions → Release → a execução**, clique em **Re-run jobs → Re-run failed jobs**. Em
   produção, o job pede a aprovação de novo.
3. Se o erro falar em usuário, senha ou URL malformada, o problema é o secret
   `STOREFRONT_DIRECT_URL` do environment no GitHub; repetir não resolve.

Para rodar de novo sem merge novo: **Actions → Release → Run workflow** (branch `main`).

**Migrations precisam ser aditivas.** O workflow **Migrations** recusa no PR comandos que
quebram o código anterior (remover, renomear, mudar tipo, `NOT NULL` sem `DEFAULT`).
Remover ou renomear vai em dois PRs. Se for mesmo necessário, o proprietário põe o rótulo
`migration-destrutiva` no PR.

### Configuração única

Faça uma vez, nesta ordem. Credenciais vão só para os secrets do GitHub, nunca para o
repositório nem para a conversa.

Tudo nos passos 1 a 3 é do **banco do ERP** (projeto do Neon do `erp-mafa`), que é o que o
Release migra. O banco do site só entra pelo secret opcional `STOREFRONT_DIRECT_URL`. O
diagnóstico é o do **site**, porque ele testa ao mesmo tempo a API do ERP e o banco do site.

1. **Neon (projeto do ERP).**
   - Faça o *Reset password* do papel dono do banco (`neondb_owner`), porque a senha antiga
     apareceu em um terminal.
   - Copie a connection string **direta** (sem `-pooler`) do dono em duas branches: a
     principal (produção) e a `homologacao`.
   - Em **Account settings → API keys**, crie uma chave chamada `github-release`.
   - Anote o **Project ID** (Settings → General) e o nome da branch principal (`main` ou
     `production`).
2. **GitHub → Settings → Environments → New environment `homologacao`:**
   - *Deployment branches and tags:* **Selected branches**, só `main`.
   - Secrets:
     - `DIRECT_URL`: URL direta do dono, branch `homologacao`;
     - `NEON_API_KEY`;
     - `VERCEL_BYPASS_SECRET`: o *Protection Bypass for Automation* do projeto
       `mafa-storefront` (Settings → Deployment Protection), para o diagnóstico passar pelo
       login da prévia. É outro segredo, diferente do bypass do projeto da API;
     - opcional, `STOREFRONT_DIRECT_URL`: URL direta da branch `homologacao` do banco do site.
   - Variables:
     - `NEON_PROJECT_ID`;
     - `NEON_BRANCH` = `homologacao`;
     - `DIAGNOSTICO_URL` =
       `https://mafa-storefront-git-homologacao-matheus-projects-b32988a3.vercel.app/api/diagnostico`.
       É a URL fixa da branch: o Vercel a aponta sempre para o deploy mais recente da
       `homologacao`, ao contrário da URL de cada deploy, que muda. Fica em Deployments → um
       deploy da branch → *Domains*;
     - opcional, `SITE_URL`.
3. **GitHub → Environments → New environment `producao`:**
   - *Required reviewers:* você.
   - Deixe **desmarcado** *Prevent self-review*, porque o merge sai da sua conta.
   - *Deployment branches and tags:* só `main`.
   - Secrets: `DIRECT_URL` (URL direta do dono, branch principal), `NEON_API_KEY` e,
     opcional, `STOREFRONT_DIRECT_URL` (banco do site em produção).
   - Variables:
     - `NEON_PROJECT_ID`;
     - `NEON_BRANCH` = nome da branch principal;
     - `DIAGNOSTICO_URL` = `https://mafa-storefront.vercel.app/api/diagnostico`;
     - opcional, `SITE_URL`.
4. **Vercel.** Nos três projetos (`erp-mafa-api`, `erp-mafa-web` e `mafa-storefront`):
   **Settings → Environments → Production → Branch Tracking**, troque `main` por `producao`.
   Em versões antigas do painel, fica em *Settings → Git → Production Branch*. A branch
   `producao` já existe no GitHub. A partir daí, merge na `main` só gera prévia.
5. **Primeira execução.** Faça o merge do PR do pipeline. O Release roda e, sem migrations
   pendentes, mostra se a configuração está certa. Se algo falhar, a mensagem do passo diz
   qual secret ou variável conferir.

## Aplicar migrations à mão (caminho de emergência)

Use só se o GitHub Actions estiver fora do ar ou o Release não puder rodar. Com o pipeline
funcionando, as migrations nunca são aplicadas à mão.

**Regra de ordem:** migration primeiro, código depois. Migrations deste projeto são aditivas
(colunas opcionais, tabelas e índices novos), então o código antigo continua funcionando com o
banco já migrado; o contrário (código novo com banco antigo) quebra as telas que leem a coluna
nova.

1. **Ver o que já foi aplicado.** No SQL Editor do Neon (banco de produção):
   ```sql
   select migration_name, finished_at
   from _prisma_migrations
   order by finished_at desc
   limit 5;
   ```
   Compare com as pastas em `apps/api/prisma/migrations/`. As que não aparecem são as pendentes.
2. **Backup instantâneo.** No Neon: Branches → *Create branch* a partir de `main` (produção),
   nome `backup-antes-<migration>`. É uma cópia do banco naquele instante; dá para voltar a ela
   se algo der errado.
3. **Aplicar.** Com o ambiente local de pé (`docker compose up -d`), usando a connection string
   **administrativa** do Neon (a mesma de `DIRECT_URL`, nunca a do papel `erp_mafa_app`):
   ```bash
   docker compose exec app sh -c 'cd apps/api && DATABASE_URL="<url-admin-neon>" DIRECT_URL="<url-admin-neon>" npx prisma migrate deploy'
   ```
   A saída lista cada migration aplicada e termina com *All migrations have been successfully applied*.

   **Cuidado com as aspas:** a URL do Neon tem `&` (`...sslmode=require&channel_binding=...`).
   Sem aspas duplas em volta de **cada** URL, o shell parte o comando no `&`, e o `npx` roda
   fora de `apps/api`. O sinal é a pergunta *Need to install the following packages:
   prisma@…*: responda **n** e corrija as aspas. Nesse caso nada foi aplicado.
4. **Conferir.** Repita o passo 1: a migration nova deve aparecer com `finished_at` preenchido.
5. **Publicar o código.** Só agora avance a branch `producao` até o commit da `main` (o
   Vercel publica a API, o web e o site).
6. **Limpar.** Depois de alguns dias sem problemas, apague a branch de backup no Neon.

Se o passo 3 falhar no meio, nada do código novo foi publicado ainda: corrija e rode de novo
(`migrate deploy` só aplica o que falta) ou restaure a branch de backup.

## Fotos de produto (Vercel Blob — ADR-0003)

Configuração única, no painel do Vercel:

1. **Storage → Create → Blob**, nome `erp-mafa-fotos`, acesso **público**.
2. **Connect Project** → projeto **web** (`erp-mafa-web`), marcando Production e Preview.
   O Vercel cria no projeto web `BLOB_STORE_ID` (e `BLOB_WEBHOOK_PUBLIC_KEY`); o SDK autentica
   sozinho com o token OIDC do deploy. Stores antigos criavam `BLOB_READ_WRITE_TOKEN` — os dois
   formatos funcionam. A API não precisa de nenhuma delas.
3. **Faça um novo deploy do web** (Redeploy ou o merge do PR): variáveis novas só valem para
   deploys feitos depois de criadas.

Sem o store conectado, o resto do app funciona normalmente; só o envio de foto responde
"O armazenamento de fotos não está configurado…".

- Caminho dos arquivos: `companies/<company_id>/products/<product_id>/<aleatório>.jpg`.
- A foto chega reduzida pelo celular (lado maior 1600 px, JPEG ~80%), ~100–400 KB cada.
- Trocar ou remover a foto apaga o arquivo antigo do Blob.
- As URLs são públicas: não usar este store para documentos sensíveis.
- Ambiente local sem store conectado: as fotos vão para `apps/web/public/uploads/` (ignorado pelo Git).

## Domínio do app (app.argosdev.com.br)

O site (projeto **web** na Vercel) responde em `app.argosdev.com.br`. A API continua no
endereço dela: o site chama a API pelo servidor (`API_BASE_URL`), sem CORS, então nada na API
muda com o domínio.

1. **Vercel → projeto web → Settings → Domains → Add**: `app.argosdev.com.br`.
   - A Vercel mostra o registro DNS a criar. Normalmente é um **CNAME** `app` →
     `cname.vercel-dns.com`; às vezes ela mostra um valor próprio do projeto. **Use exatamente
     o valor que a Vercel mostrar.**
2. **No DNS de argosdev.com.br** (no Registro.br ou onde o DNS estiver hospedado): criar o
   CNAME `app` com o valor da Vercel. Não mexer nos registros que já existem (site, e-mail).
3. Esperar a Vercel marcar o domínio como **Valid Configuration**. O certificado HTTPS é
   emitido sozinho, em alguns minutos.
4. **Variável de ambiente:** se existir `NEXT_PUBLIC_APP_NAME` no projeto web, remover ou
   trocar para `Vendaí` (ela sobrescreve o nome do app instalado). Depois, **Redeploy**.
5. **Opcional — gestao.mafastore.com.br:** no mesmo projeto, adicionar
   `gestao.mafastore.com.br`, escolher **Redirect to `app.argosdev.com.br`** (308) e criar o
   CNAME `gestao` no DNS de mafastore.com.br com o valor indicado pela Vercel.

Depois da troca:

- O endereço antigo `*.vercel.app` continua funcionando.
- O login vale por endereço: no domínio novo é preciso entrar de novo uma vez.
- O app instalado no celular fica preso ao endereço em que foi instalado. Para ter o ícone e
  o nome novos: remover o ícone antigo, abrir `app.argosdev.com.br` e instalar de novo
  (Android: menu → Instalar app; iPhone: Compartilhar → Adicionar à Tela de Início).

# Homologação (ADR-0016)

Ambiente igual à produção, com dados reais **anonimizados**, onde toda migration e toda fase
da integração com o e-commerce são validadas antes de chegar à loja.

## 1. Banco de homologação (Neon)

1. No Neon, crie a branch `homologacao` a partir de `main` (produção), com os dados atuais.
2. Na branch `homologacao`, em **Roles**, faça *Reset password* do papel `erp_mafa_app`.
   Homologação nunca usa senha de produção.
3. Guarde no gerenciador de senhas as duas URLs da branch:
   - **`DATABASE_URL` de homologação:** papel `erp_mafa_app`, conexão *pooled*.
   - **`DIRECT_URL` de homologação:** papel dono do banco, conexão *direct*.
4. **Marque o banco como homologação.** No SQL Editor do Neon, com a branch `homologacao`
   e o banco do ERP selecionados, rode o comando abaixo como dono do banco (o papel padrão
   do SQL Editor). Ele grava `homologacao` como comentário do banco. **Nunca rode isso na
   branch `main`.**
   ```sql
   DO $$ BEGIN EXECUTE format('COMMENT ON DATABASE %I IS %L', current_database(), 'homologacao'); END $$;
   ```
   Para conferir: `SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = current_database();`
   deve mostrar `homologacao`. (Não use `ALTER DATABASE ... SET app.environment`: no Neon o
   dono do banco não é superusuário e o Postgres recusa com `permission denied to set parameter`.)

**Atenção:** até o passo 2, a branch tem dados pessoais reais. Não conecte nenhum deploy a ela
antes de concluir a anonimização.

## 2. Anonimização

Rode a partir do ambiente local (`docker compose up -d`):

1. **Gere o hash da senha de homologação**, que passa a valer para todos os usuários da
   equipe (decisão D6 da Fase 1). Use uma senha nova, nunca a de produção. Copie a linha que
   começa com `$argon2id$`.
   ```bash
   docker compose exec app node scripts/homolog/hash-password.mjs
   ```
2. **Anonimize**, com a `DIRECT_URL` da branch `homologacao` e o hash entre aspas simples:
   ```bash
   docker compose exec -T app psql "<DIRECT_URL de homologação>" -v ON_ERROR_STOP=1 -v homolog_password_hash='<hash>' -f - < scripts/homolog/anonymize.sql
   ```
   Se o banco não tiver a marca do passo 1.4, o script recusa e não altera nada. A saída
   termina com `Anonimização concluída`.

   O papel da URL precisa ser dono das tabelas com RLS ou ter `BYPASSRLS`. Se não for, o
   script para antes de alterar dados e lista cada tabela com o seu dono: use a URL desse
   papel. Rode sempre pelo container `app`: o container `postgres` (Alpine) não resolve os
   endereços do Neon (`could not translate host name ... Try again`).
3. **Confira.** Todas as linhas da coluna `pendentes` precisam ser `0`.
   ```bash
   docker compose exec -T app psql "<DIRECT_URL de homologação>" -f - < scripts/homolog/verify.sql
   ```

O que o script anonimiza, sem apagar vendas, compras nem lançamentos:
- clientes e contatos de fornecedores;
- senhas da equipe;
- sessões e convites;
- links públicos de recibo;
- chaves Pix;
- cópias brutas de importações;
- dados de antes e depois da auditoria ligados a pessoas.

## 3. Deploys apontando para a homologação (Vercel)

A homologação usa um branch Git de longa duração chamado `homologacao`. No Vercel, as
variáveis de ambiente de **Preview** podem ser limitadas a esse branch.

1. Projeto `erp-mafa-api` → **Settings → Environment Variables**. Para o ambiente
   **Preview**, limitado ao branch `homologacao`:
   - `DATABASE_URL` e `DIRECT_URL` de homologação;
   - `JWT_SECRET` novo, diferente do de produção;
   - demais variáveis com os mesmos valores de produção, exceto segredos.
2. Projeto `erp-mafa-web`: `API_BASE_URL` de Preview, limitado ao branch `homologacao`,
   apontando para o domínio do deploy da API desse branch.
3. Os deploys de prévia exigem login do Vercel (Deployment Protection). Para pessoas, basta
   estar logado. Para chamadas entre servidores (web → API, site → API), use o *Protection
   Bypass for Automation* do projeto da API:
   - no projeto da API, em **Settings → Deployment Protection**, gere o segredo de
     *Protection Bypass for Automation*;
   - no projeto do web, cadastre-o como `API_PROTECTION_BYPASS_SECRET` (Preview, limitado
     ao branch `homologacao`). O web o envia no cabeçalho `x-vercel-protection-bypass`, só
     de servidor para servidor.

   Na produção a variável fica vazia, porque o domínio da API não exige login do Vercel.
4. Se o web ou o site usar um domínio próprio para a homologação (por exemplo, um subdomínio
   na Hostinger), crie o **CNAME** no DNS apontando para o Vercel. Sem ele, o web responde
   `fetch failed` no login, porque não alcança a API.

### Manter o branch `homologacao`

- O Vercel só aceita limitar variáveis a um branch que já existe no GitHub. Crie o branch
  antes de configurar o Preview.
- O branch recebe o código pelo workflow **Release** (ADR-0020), que faz merge da `main` depois
  de aplicar as migrations na homologação. Para testar um branch ainda em revisão, faça merge
  dele à mão, nunca com `push --force`, e aplique antes as migrations dele pelo caminho de
  emergência.
- Os projetos pulam o deploy quando o commit não altera o app nem as dependências dele
  (*Skipped - Not affected*). Um commit vazio, ou um merge sem mudança de arquivos, **não**
  gera deploy. Para publicar sem commit novo, use **Deployments → Create Deployment** no
  projeto, com o branch `homologacao`.
- Variável nova só vale para deploys feitos depois dela: depois de mudar uma variável, faça
  **Redeploy**.

## 3.1 Logs e limite de requisições (ADR-0016)

- **Logs:** a API grava uma linha JSON por requisição no log da função do Vercel, com
  `requestId`, método, rota, status, duração e empresa. Para seguir um erro, procure pelo
  `requestId` (cabeçalho `X-Request-Id` da resposta). O web repassa o `x-vercel-id` da
  requisição original, então o mesmo id aparece nos dois projetos.
  `LOG_REQUESTS=false` desliga essa linha.
- **Limite de requisições:** contado no Postgres (`rate_limit_buckets`), em janelas de 60 s,
  e vale para todas as instâncias. Acima do limite, a API responde 429 (`RATE_LIMITED`)
  com `Retry-After`.

  | Variável | Padrão | O que limita |
  |---|---|---|
  | `RATE_LIMIT_LOGIN_PER_ACCOUNT` | 10 | tentativas de login por e-mail |
  | `RATE_LIMIT_LOGIN_PER_IP` | 100 | tentativas de login por IP |
  | `RATE_LIMIT_REFRESH_PER_IP` | 300 | renovações de sessão por IP |
  | `RATE_LIMIT_PAYMENT_NOTIFICATION_PER_IP` | 300 | avisos de pagamento por IP de origem |

  O limite por IP é mais folgado porque todo login pelo web do ERP chega com o IP da
  função do web. Se alguém da equipe for bloqueada sem motivo, aumente a variável no Vercel
  e faça *Redeploy*. Para liberar na hora, apague as linhas da janela atual:

  ```sql
  DELETE FROM rate_limit_buckets WHERE window_start >= now() - interval '2 minutes';
  ```

## 3.2 Credencial do site (ADR-0008)

1. Rode o seed de papéis depois da migration `20261201140000_integration_clients` (seção 4),
   para o proprietário receber `manage_integrations`.
2. No ERP, em **Configurações → Integrações**, crie a credencial "Site MAFA Store" com o
   escopo `catalog:read`. Para vender (Fase 5, PR-D), marque também `orders:read`
   (**Consultar pedidos**) e `orders:write` (**Criar pedidos**). O escopo não muda depois:
   crie outra credencial, troque a variável no site, refaça o deploy e só então revogue a antiga.
3. A credencial (`mfs_…`) aparece **uma única vez**. Guarde-a direto na variável de ambiente
   do projeto do site no Vercel, nunca em chat, e-mail ou repositório.
4. Crie uma credencial em homologação e outra em produção. Nunca reaproveite.
5. Se vazar, revogue na mesma tela: o site perde o acesso na requisição seguinte. Depois,
   crie outra e troque a variável.

O limite por credencial é `RATE_LIMIT_CHANNEL_PER_CREDENTIAL` (padrão 600 por minuto).

## 3.2.1 Job agendado e webhooks (ADR-0013; ADR-0023; D21, D22)

O Vercel Cron chama `GET /api/v1/jobs/dispatch` de hora em hora (`apps/api/vercel.json`; ADR-0026), só nos
deploys de **produção**. O job cancela pedidos não pagos vencidos, libera reservas vencidas,
avisa início e fim de promoções e envia os eventos ao site.

1. **`CRON_SECRET` (D22).** Valor aleatório gerado pelo proprietário (`openssl rand -base64 32`),
   cadastrado em **Vercel → erp-mafa-api → Settings → Environment Variables**, ambiente
   **Production**. O Vercel o envia como `Authorization: Bearer <valor>`. Sem a variável, a
   rota responde 503 e nada é enviado. A expiração continua funcionando nas leituras, e os
   eventos ficam na fila.
2. **Conferir:** depois do deploy, **Vercel → erp-mafa-api → Settings → Cron Jobs** lista
   `/api/v1/jobs/dispatch`. O log da função mostra uma chamada por hora, com resposta 200.
   Os eventos não esperam o job: saem logo depois da mudança (ADR-0027), também na homologação.
   O job cobre o que falhou, as promoções agendadas e os pedidos vencidos.
3. **Webhook (D21):** em **Configurações → Integrações**, use "Configurar webhook" na
   credencial do site, com o endereço `https://` que o site expõe. O segredo `whsec_…`
   aparece **uma única vez**. Guarde-o na variável do projeto do site, nunca em chat. Trocar
   o endereço gera outro segredo. Sem webhook, nenhum evento é gravado para a credencial.
4. **Eventos falhos:** a mesma aba lista os eventos por estado. O falho (10 tentativas em
   cerca de 24 horas) mostra o último erro e o botão "Reenviar". Cada falho gera uma linha
   de erro no log da API (`EventDispatcherService`).
5. **Homologação:** o Vercel Cron não roda em Preview, mas os eventos saem mesmo assim, logo
   depois de cada mudança. Para testar a limpeza do job lá, chame a rota à mão com um
   `CRON_SECRET` próprio de Preview, se houver.

## 3.2.2 Pagamento online pela InfinitePay (ADR-0024)

1. **`API_PUBLIC_URL`:** cadastre em **Vercel → erp-mafa-api → Settings → Environment
   Variables**, ambiente **Production**, com `https://erp-mafa-api.vercel.app`. Não é segredo.
   Sem ela, a API recusa criar a cobrança, porque o pagamento chegaria sem o ERP saber.
2. **Chave da API, InfiniteTag e taxas:** o proprietário cadastra em **Configurações →
   Integrações → Pagamento online**. A chave é enviada uma vez e não volta para a tela. Nunca
   em chat, repositório ou variável de ambiente. Ao salvar pela primeira vez, o ERP cria a
   conta "InfinitePay a liquidar" e uma forma de pagamento inativa, usada só pelo site.
3. **Endereço do aviso:** o ERP o envia à InfinitePay em cada link, com um token secreto. O
   log da API oculta o token. O log de requisições do Vercel mostra o endereço completo, então
   não o compartilhe.
4. **Avisos recebidos:** ficam em `payment_notifications`, com o estado, o erro e os nomes dos
   campos. `failed` quer dizer que a consulta não confirmou, e a InfinitePay reenvia.
5. **Credencial do site:** precisa dos escopos `orders:read` e `orders:write`.
6. **Dinheiro do cartão:** se o aviso de liberação não vier, use **Já caiu** no Financeiro ou
   **Registrar dinheiro liberado** no pedido, depois de conferir no app.
7. **Pagamentos para conferir** (tela Pedidos): valor diferente, pedido vencido ou já pago.
   Estorne pelo app da InfinitePay e confirme no pedido. O reembolso de pedido confirmado
   começa pelo cancelamento no ERP; depois, estorne no app e confirme.
8. **Teste com pagamento real:** siga o [roteiro de validação](validacao-infinitepay.md).

## 3.3 Carga do catálogo do protótipo (ADR-0019, item 5)

Carrega os 39 produtos do protótipo do site (`apps/api/prisma/data/prototype-catalog.json`,
gerado de `apps/storefront/prototype` por `scripts/catalog/export-prototype-catalog.mjs`)
numa empresa da homologação. **Nunca em produção**: o script recusa banco sem a marca de
homologação.

1. Espere o Release terminar a homologação (as migrations precisam estar aplicadas).
2. No GitHub, em **Actions → Carga do catálogo (homologação) → Run workflow**, rode na `main`
   com o campo da empresa vazio. O job lista as empresas do banco e para.
3. Rode de novo com o id da empresa. O job confere o banco, faz um backup no Neon
   (`backup-carga-catalogo-*`) e carrega.
4. O que a carga faz:
   - produto com o mesmo SKU é enriquecido: só preenche o que está vazio (slug, descrição
     curta, gênero, nome em árabe, marca, linha, tipo e volume da variação principal), cria os
     decants que faltam e a ficha, se ainda não houver. Preço, custo e estoque do que já
     existe não mudam;
   - os demais são criados **inativos**, sem estoque e com custo zero, com o preço de venda
     do protótipo;
   - toda ficha carregada fica **em revisão**; nada é publicado no site. Sem fotos: o
     protótipo não traz as imagens para o repositório.
5. Rodar de novo não duplica nada. Para desfazer, use o backup do passo 3.

Com a URL do dono do banco, o script desliga e religa o `FORCE ROW LEVEL SECURITY` dentro da
transação de cada produto, como as migrations com backfill: se algo falhar, o rollback
devolve o `FORCE`.

## 4. Migrations em homologação

O workflow **Release** aplica toda migration nova **primeiro** na homologação, e o seed de
papéis roda junto. À mão, só no caminho de emergência, com a `DIRECT_URL` da branch:

```bash
docker compose exec app sh -c 'cd apps/api && DATABASE_URL="<DIRECT_URL de homologação>" DIRECT_URL="<DIRECT_URL de homologação>" npx prisma migrate deploy'
```

- **Seed:** depois de uma migration que adiciona permissão, rode o seed de papéis
  (`npx prisma db seed`) com a mesma URL, primeiro em homologação e depois em produção.
- **Para recomeçar:** use *Reset from parent* na branch `homologacao` do Neon e repita as
  seções 1.2, 1.4 e 2.

# Site (apps/storefront) — ADR-0015

O e-commerce é um app separado, com projeto Vercel e banco próprios. Ele **nunca** recebe
variável do banco do ERP.

## 1. Banco do site (Neon)

1. No Neon, crie um banco `mafa_storefront`: um projeto novo (recomendado) ou outro banco
   no mesmo projeto, com papel próprio. Nunca reaproveite o papel nem a URL do ERP.
2. Crie também a branch `homologacao` desse banco, para a prévia.
3. Guarde as duas URLs (pooled e direct) no gerenciador de senhas.
4. Aplique as migrations do site com a URL *direct*:

   ```bash
   docker compose exec app sh -c 'cd apps/storefront && STOREFRONT_DATABASE_URL="<URL direct>" STOREFRONT_DIRECT_URL="<URL direct>" npx prisma migrate deploy'
   ```

## 2. Projeto no Vercel

1. **Add New → Project**, importe este repositório e dê o nome `mafa-storefront`.
2. **Root Directory:** `apps/storefront`. Deixe ligada a opção de incluir arquivos fora da
   raiz, porque o app usa `packages/storefront-contracts`. A lista de pastas da importação
   vem da `main`; se a pasta ainda não estiver lá, digite o caminho depois em **Settings →
   Build and Deployment → Root Directory**.
3. **Framework:** Next.js. Os comandos ficam no padrão.
4. **Settings → Build and Deployment:**
   - **Ignored Build Step:** deixe em *Automatic*;
   - em **Root Directory**, ligue *Skip deployments when there are no changes to the root
     directory or its dependencies*. O site só faz deploy quando ele ou os contratos mudam,
     como a API e o web.
5. **Environment Variables:**

   | Variável | Production | Preview (branch `homologacao`) |
   |---|---|---|
   | `STOREFRONT_DATABASE_URL` / `STOREFRONT_DIRECT_URL` | banco do site | branch `homologacao` do banco do site |
   | `ERP_API_BASE_URL` | `https://erp-mafa-api.vercel.app/api/v1` | domínio da API de homologação |
   | `STOREFRONT_API_CREDENTIAL` | credencial criada no ERP de produção | credencial criada no ERP de homologação |
   | `ERP_API_PROTECTION_BYPASS_SECRET` | vazio | segredo de bypass do projeto da API (seção 3, item 3) |
   | `ERP_WEBHOOK_SECRET` | segredo `whsec_…` do ERP de produção (seção 2.1) | segredo `whsec_…` do ERP de homologação |
   | `STORE_WHATSAPP` (opcional) | WhatsApp do atendimento, só números, com 55 e DDD | o mesmo |
   | `SITE_URL` (opcional) | endereço público do site; vazio, vale o endereço fixo do projeto | vazio (vale o endereço fixo da branch) |
   | `CHECKOUT_ENABLED` | vazio até o piloto | `true` |
   | `SITE_SECRET` | segredo próprio (seção 2.3) | outro segredo |
   | `RESEND_API_KEY` | chave do Resend de produção (seção 2.4) | outra chave |
   | `EMAIL_FROM` | `MAFA Store <pedidos@avisos.mafastore.com.br>` | o mesmo |
   | `EMAIL_REPLY_TO` (opcional) | caixa que alguém da loja lê | o mesmo |
   | `LIMIT_*` (opcional) | vazio; os padrões estão no `.env.example` | vazio |

   `STORE_WHATSAPP` vazio esconde os botões de atendimento. `ERP_UPLOADS_BASE_URL` é só do
   ambiente local: no Vercel as fotos vêm do Blob.

   A credencial vem de **Configurações → Integrações** do ERP (seção 3.2). Nunca use
   `NEXT_PUBLIC_` em nenhuma delas.
6. Confira que **nenhuma** variável `DATABASE_URL`/`DIRECT_URL` do ERP foi copiada para este
   projeto, e confira os nomes letra por letra: um nome errado (como `DATASABE`) faz a
   variável não existir para o site.
7. O primeiro deploy de cada ambiente é criado à mão: **Deployments → Create Deployment**,
   com o branch `main` (produção) ou `homologacao` (prévia).

## 2.1 Avisos do ERP para o site (ADR-0025, itens 26 a 28)

O ERP avisa o site quando um produto muda, em `POST /api/webhooks/erp`. O aviso só derruba o
cache: a visita seguinte lê o preço novo. Sem aviso, o cache vence sozinho em 10 minutos.

**Antes:** a tabela `webhook_inbox` precisa existir no banco do site. O Release a cria quando
o secret `STOREFRONT_DIRECT_URL` está em **GitHub → Settings → Environments** (`homologacao` e
`producao`). Sem ele, aplique a migration à mão (seção 1, item 4). Sem a tabela, a rota
responde 503 e o ERP tenta de novo.

**Produção:**
1. No ERP, **Configurações → Integrações → Credenciais**, na credencial do site, clique em
   **Configurar webhook**.
2. Preencha `https://<domínio do site>/api/webhooks/erp` e clique em **Salvar**.
3. Copie o segredo `whsec_…`, que aparece uma vez só. No Vercel, projeto `mafa-storefront`,
   **Settings → Environment Variables → Add**: nome `ERP_WEBHOOK_SECRET`, ambiente
   **Production**.
4. **Deployments → último deploy de produção → menu ⋯ → Redeploy**. A variável só vale em
   deploy novo.
5. Mude um texto de um produto publicado. Em até um minuto, **Configurações → Integrações →
   Eventos enviados ao site** mostra o evento entregue.

**Homologação.** O site de prévia pede login do Vercel, e o aviso não tem como entrar. A saída é
o próprio *Protection Bypass for Automation*, que o Vercel também aceita no endereço:
1. No Vercel, projeto `mafa-storefront`, **Settings → Deployment Protection → Protection Bypass
   for Automation**, crie um segredo só para este uso. Não reaproveite o do Release: assim,
   revogar um não derruba o outro.
2. No ERP de homologação, configure o webhook com
   `https://<domínio fixo da branch homologacao>/api/webhooks/erp?x-vercel-protection-bypass=<segredo>`.
3. Guarde o `whsec_…` em `ERP_WEBHOOK_SECRET`, ambiente **Preview** (branch `homologacao`), e
   refaça o deploy.
4. Para conferir, mude o preço de um produto publicado no ERP de homologação. Em segundos, o
   evento aparece como enviado em **Configurações → Integrações**, e o site mostra o preço novo.

O endereço com o segredo fica visível na tela Integrações e na auditoria do ERP de
homologação. Ele só abre a prévia do site, mas **nunca** use esse formato em produção, que não
pede login. Se o endereço vazar, apague o segredo na mesma tela do Vercel.

Resposta da rota, para ler nos eventos do ERP: 200 (feito ou repetido), 400 (fora do
contrato), 401 (segredo diferente ou relógio com mais de 5 minutos), 413 (grande demais) e 503
(falta variável, ou falhou e o ERP tenta de novo). No log do site, procure `aviso_recusado`,
`aviso_falhou` ou `aviso_nao_configurado`.

## 2.2 Ver o site no ambiente local

**Testes do site.** Os de pedido usam um Postgres de verdade, num banco cujo nome termina em
`_test`. Uma vez só:

```bash
docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" mafa_storefront_test'
```

Depois, aplique as migrations nele (`prisma migrate deploy` com `STOREFRONT_DATABASE_URL` e
`STOREFRONT_DIRECT_URL` apontando para o banco de teste) e rode `vitest` com
`STOREFRONT_TEST_DATABASE_URL`. Sem essa variável os testes de pedido são pulados no computador;
no CI, a falta dela é erro.

O app do site sobe na porta 3002 (`pnpm --filter @erp-mafa/storefront dev`, dentro do
contêiner). O `docker-compose.yml` publica a porta; em contêiner antigo, ela só passa a valer
quando ele for recriado (`docker compose up -d`).

## 2.3 Abrir e fechar a compra (ADR-0025)

Com `CHECKOUT_ENABLED` vazio o site é só vitrine: não há sacola, e o produto mostra "A compra
pelo site abre em breve". Em produção ela fica fechada até o piloto (D32 e textos jurídicos).
O ERP avisa o site logo depois de cada mudança (ADR-0027), e isso depende do webhook da seção 2.1.

**Abrir na homologação**, no Vercel, projeto `mafa-storefront`:
1. A credencial em `STOREFRONT_API_CREDENTIAL` precisa dos escopos de pedido (seção 3.2 do ERP).
2. **Settings → Environment Variables → Add New**: nome `SITE_SECRET`. No campo do valor, cole
   o que `openssl rand -base64 32` mostrar no seu terminal. Em **Environments**, deixe só
   **Preview**, marque **Sensitive** e clique em **Save**.
3. **Add New** de novo: `CHECKOUT_ENABLED`, valor `true`, só **Preview**.
4. **Deployments →** último deploy da branch `homologacao` **→ menu ⋯ → Redeploy**.
5. Confira: a sacola aparece no topo do site e o produto mostra **Adicionar à sacola**.

`CHECKOUT_ENABLED`, `STORE_WHATSAPP` e `SITE_URL` são lidas também no build, porque há páginas
geradas nele. Precisam estar em `apps/storefront/turbo.json`: o Turborepo esconde do build o que
não está declarado. Se a sacola aparece no início mas `/sacola` dá 404, a causa é essa.

O cliente paga na página da InfinitePay configurada no ERP daquele ambiente. O provedor não tem
ambiente de testes (ADR-0024): um pagamento feito na homologação é dinheiro de verdade.

**Fechar às pressas:** apague `CHECKOUT_ENABLED` e refaça o deploy. As páginas dos pedidos já
feitos, a volta do pagamento e os e-mails continuam funcionando, mas **Pagar agora** também para
de abrir. Quem já está na página da InfinitePay ainda consegue pagar.

**`SITE_SECRET` é permanente.** Trocar o valor invalida todos os links de acompanhamento já
enviados e a volta de quem está pagando. Troque só se ele vazar.

**Limites contra abuso (D42)**, por hora e por IP, mais o de pedidos não pagos por e-mail:
3 pedidos aguardando pagamento por e-mail, 20 pedidos, 40 aberturas de pagamento, 200 leituras
de sacola e 60 consultas de CEP. O IP é guardado só como código irreversível. Para mudar, crie a
variável `LIMIT_…` correspondente do `.env.example` e refaça o deploy.

No log do site, procure:

| Evento | O que quer dizer |
|---|---|
| `compra_nao_configurada` | falta `SITE_SECRET`, ou ele tem menos de 32 caracteres |
| `pedido_falhou` | o pedido não foi criado; o motivo vem na linha |
| `pedido_sem_resposta` | o ERP não respondeu; confirmar de novo não cria outro pedido |
| `pagamento_nao_abriu` | pedido criado, mas o ERP não devolveu a página de pagamento |
| `volta_do_pagamento`, `volta_sem_conferencia` | a conferência no ERP falhou na volta; a página tenta de novo |
| `pedido_desatualizado` | o ERP não respondeu e a página mostra o último estado conhecido |
| `email_do_pedido` | o e-mail não saiu; o site tenta de novo por até 23 horas |
| `limite_indisponivel` | o banco do site não respondeu ao conferir um limite |

Nenhuma linha traz e-mail, nome, endereço ou o link do cliente.

## 2.4 E-mails do pedido pelo Resend (D34, D35)

Sem esta parte o site vende, mas o cliente não recebe e-mail: ele acompanha só pelo link da
tela. Faça uma vez.

**A. Conta e domínio**
1. Entre em `https://resend.com` e crie a conta com um e-mail da loja.
2. No menu da esquerda, **Domains → Add Domain**. Em **Name**, digite
   `avisos.mafastore.com.br`. Um subdomínio protege o e-mail principal da loja. Escolha a região
   (São Paulo, se aparecer) e clique em **Add**.
3. A tela mostra os registros de DNS, na aba **Records**: linhas com **Type**, **Name** e
   **Value** (e **Priority** na linha MX). Deixe-a aberta.

**B. DNS**
1. Abra o painel de onde o `mafastore.com.br` é administrado (Registro.br, ou o serviço para onde
   os servidores DNS dele apontam) e entre na parte de **DNS / Zona DNS**.
2. Crie um registro para cada linha do Resend, copiando **Type**, **Name** e **Value** exatos.
   Alguns painéis completam o domínio sozinhos: se o nome ficar
   `….mafastore.com.br.mafastore.com.br`, apague a parte repetida.
3. Só **acrescente** registros. Não apague nem mude os que já existem: eles mantêm o site e o
   e-mail atuais.
4. Volte ao Resend e clique em **Verify DNS Records**. Costuma levar minutos e pode chegar a 72
   horas. Pronto quando o domínio mostrar **Verified**.

**C. Chave**
1. No Resend, **API Keys → Create API Key**. **Name:** `site-homologacao`; **Permission:**
   **Sending access**; **Domain:** `avisos.mafastore.com.br`. Clique em **Add**.
2. A chave aparece uma vez só. Cole-a direto no Vercel, nunca em conversa ou e-mail.
3. Quando for abrir a produção, repita com o nome `site-producao`.

**D. Vercel**, projeto `mafa-storefront`, **Settings → Environment Variables → Add New**:
1. `RESEND_API_KEY`: a chave, só **Preview**, **Sensitive**.
2. `EMAIL_FROM`: `MAFA Store <pedidos@avisos.mafastore.com.br>`, só **Preview**.
3. `EMAIL_REPLY_TO` (opcional): a caixa que recebe as respostas dos clientes.
4. Refaça o deploy da branch `homologacao`.

**E. Conferir:** faça um pedido na homologação com um e-mail seu. O "Pedido N recebido" chega em
instantes; o envio também aparece no Resend, em **Emails**. Se não chegar, olhe a caixa de spam e
o evento `email_do_pedido` no log.

O plano gratuito tem teto diário de envios (D34). Passando dele, o site tenta de novo por até 23
horas e depois desiste daquele e-mail, sem afetar o pedido.

## 3. Conferir

Abra `https://<domínio do site>/api/diagnostico`. A resposta esperada é
`{"erp":"ok","banco":"ok",...}` com status 200.

- `erp: "erro"`: credencial errada ou revogada, URL da API errada ou, na prévia, falta o
  bypass;
- `banco: "erro"`: URL do banco do site;
- `nao_configurado`: falta a variável, ou o deploy é anterior a ela.

**Catálogo vazio** ("A seleção está chegando") quer dizer que o ERP respondeu, mas não há
produto ativo e publicado no site. **"O catálogo não abriu agora"** quer dizer que o ERP não
respondeu e não havia nada guardado; procure `catalogo_indisponivel` no log.
`catalogo_desatualizado` indica que o site está mostrando o último catálogo conhecido.

A resposta nunca mostra a credencial nem a mensagem técnica. O motivo de cada falha vai para
o log do servidor: em **Logs** do projeto, procure `diagnostico_falhou`. A linha traz `check`
(`erp` ou `banco`) e `motivo`, com URL, senha e credencial ocultadas.

O Prisma do site roda sem motor nativo (`engineType = "client"`, com `@prisma/adapter-pg`).
Com o motor nativo, o Vercel não levava o binário para a função, e o banco dava erro com
*could not locate the Query Engine*. O domínio `mafastore.com.br`
entra quando o site for lançado (ADR-0015); até lá, o site responde com
`X-Robots-Tag: noindex`.
