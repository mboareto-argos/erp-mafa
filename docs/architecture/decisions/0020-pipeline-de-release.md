# ADR-0020 — Pipeline de release: homologação automática e produção com aprovação

## Status
Aceito (07/12/2026), aprovado pelo proprietário. Implementado em
`.github/workflows/release.yml`, `.github/workflows/migrations.yml` e `scripts/release/`.

Não edita ADRs anteriores. Substitui o procedimento manual de "Aplicar migrations em
produção" do runbook, que fica como caminho de emergência.

## Contexto
Até a Fase 2, a publicação dependia de passos manuais do proprietário:
- aplicar cada migration à mão, com a URL administrativa do Neon, primeiro na homologação
  e depois na produção;
- só então fazer o merge, porque o Vercel publica a produção a cada push na `main`.

Esse fluxo é lento e frágil:
- Esquecer a ordem quebra a produção. Código novo com banco antigo lê colunas que ainda não
  existem.
- URLs com `&` sem aspas já partiram o comando no shell.
- A cada migration o proprietário precisa abrir o terminal.

O proprietário quer só revisar e aprovar.

## Decisão

### Fluxo
1. **PR e revisão.** O CI roda no PR. O proprietário revisa e aprova, e o agente faz o merge
   na `main`.
2. **Homologação, automática.** Com o CI verde na `main`, o workflow `Release`:
   - confere o banco (`scripts/release/check-database.sql`): ambiente certo e donos das
     tabelas;
   - faz backup no Neon (`neon-backup.sh`);
   - aplica as migrations do ERP e, se configurado, as do site, e roda o seed de papéis;
   - faz merge da `main` na branch `homologacao` (o Vercel publica a prévia);
   - espera os deploys (`wait-vercel.sh`) e confere o `/api/diagnostico` do site.
3. **Produção, com aprovação.** O job de produção usa o environment `producao` do GitHub,
   que tem o proprietário como *required reviewer*. O job só começa depois do clique em
   *Review deployments → Approve*. Aí repete conferência, backup, migrations e seed e, por
   último, avança a branch `producao` (só fast-forward). Depois espera os deploys e confere
   o diagnóstico.

### A produção do Vercel acompanha a branch `producao`
Os projetos do Vercel (`erp-mafa-api`, `erp-mafa-web` e `mafa-storefront`) passam a ter
`producao` como *Production Branch*. Um merge na `main` gera só deploys de prévia. O código
chega à produção quando o workflow avança `producao`, sempre depois da migration.

Foi escolhido no lugar de *deploy hooks* ou da CLI do Vercel. Não exige token do Vercel no
GitHub, não depende do *Ignored Build Step*, e segue o mesmo padrão da branch `homologacao`,
que já funciona.

### Migrations aditivas
Entre a migration e o deploy, o código anterior roda com o banco novo. Por isso:
- migrations só adicionam: tabela, coluna opcional ou com `DEFAULT`, índice, enum;
- remover ou renomear vai em dois PRs: primeiro o código para de usar, depois a migration
  remove;
- o workflow `Migrations` recusa, nos PRs, comandos não aditivos (`DROP TABLE/COLUMN`,
  `RENAME`, `ALTER COLUMN ... TYPE`, `SET NOT NULL`, `ADD COLUMN ... NOT NULL` sem
  `DEFAULT`, `TRUNCATE`, `DELETE FROM`). Só passa com o rótulo `migration-destrutiva`, posto
  pelo proprietário.

### Salvaguardas
- **Ambiente do banco:** o banco de homologação tem o comentário `homologacao` (runbook). O
  job de homologação recusa um banco sem ele, e o de produção recusa um banco com ele. Isso
  impede que secrets trocados entre environments migrem o banco errado.
- **Donos das tabelas:** a conexão precisa ser dona das tabelas, superusuária ou ter
  `BYPASSRLS`. Migrations com backfill desligam o `FORCE RLS`, o que só o dono pode fazer.
- **Backup:** uma branch do Neon `backup-<ambiente>-<data>-<commit>` antes de cada migration.
  O pipeline mantém as 3 mais recentes por ambiente e nunca toca nos backups manuais.
- **Ordem:** se a conferência, o backup, a migration ou o seed falham, o código não avança. Se
  o diagnóstico da homologação falha, a produção não é liberada.
- **Concorrência:** uma release por vez (`concurrency: release`).
- **Credenciais:** ficam nos secrets dos environments do GitHub, nunca no repositório nem na
  conversa. O CI dos PRs não tem acesso a elas.

## Consequências
- O proprietário revisa o PR, testa a homologação e aprova a produção com um clique. Não roda
  comandos no banco.
- Configuração única no GitHub e no Vercel, descrita no runbook.
- O banco do site ainda não tem backup automático. Hoje ele só guarda `schema_info`, e o
  backup entra quando o site tiver dados próprios.
- O caminho manual do runbook continua valendo em emergência (GitHub Actions fora do ar, por
  exemplo), com a mesma regra de ordem.
- O plano gratuito do Neon tem limite de branches por projeto. Os backups automáticos ocupam
  até 6 (3 por ambiente); os backups manuais antigos devem ser apagados.
