-- ADR-0020: conferências antes de qualquer migration do pipeline de release.
-- Uso: psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -v ambiente=homologacao|producao -f check-database.sql
--
-- 1. O banco é do ambiente esperado. A homologação tem o comentário
--    'homologacao' no banco (runbook, seção da homologação); a produção nunca
--    tem. Protege contra secrets trocados entre os environments do GitHub.
-- 2. O papel da conexão pode alterar todas as tabelas: é dono delas (ou
--    membro do dono), superusuário ou tem BYPASSRLS. Migrations com backfill
--    desligam o FORCE RLS, o que só o dono consegue.
\set ON_ERROR_STOP on
SELECT set_config('release.ambiente', :'ambiente', false) AS ambiente;

DO $$
DECLARE
  esperado text := current_setting('release.ambiente');
  marcador text := coalesce(
    shobj_description(
      (SELECT oid FROM pg_database WHERE datname = current_database()),
      'pg_database'
    ),
    ''
  );
  privilegiado boolean;
  sem_acesso text;
BEGIN
  IF esperado NOT IN ('homologacao', 'producao') THEN
    RAISE EXCEPTION 'Ambiente desconhecido: "%". Use homologacao ou producao.', esperado;
  END IF;
  IF esperado = 'homologacao' AND marcador <> 'homologacao' THEN
    RAISE EXCEPTION 'Este banco não está marcado como homologação. Confira o secret DIRECT_URL do environment homologacao.';
  END IF;
  IF esperado = 'producao' AND marcador = 'homologacao' THEN
    RAISE EXCEPTION 'Este banco está marcado como homologação, mas o job é de produção. Confira o secret DIRECT_URL do environment producao.';
  END IF;

  SELECT rolsuper OR rolbypassrls INTO privilegiado
  FROM pg_roles WHERE rolname = current_user;

  SELECT string_agg(format('%s (dono: %s)', c.relname, pg_get_userbyid(c.relowner)), ', ' ORDER BY c.relname)
  INTO sem_acesso
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT pg_has_role(current_user, c.relowner, 'MEMBER');

  IF sem_acesso IS NOT NULL AND NOT privilegiado THEN
    RAISE EXCEPTION 'O papel % não é dono destas tabelas: %. Use a URL do dono do banco no secret DIRECT_URL.', current_user, sem_acesso;
  END IF;

  RAISE NOTICE 'Banco de % conferido: papel %, tabelas acessíveis.', esperado, current_user;
END $$;
