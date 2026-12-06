-- Anonimiza a base de HOMOLOGAÇÃO (branch do Neon criada a partir da produção).
-- ADR-0016: nenhum dado pessoal real nem senha de produção em homologação.
--
-- NUNCA rodar em produção. O script só executa se o banco tiver sido marcado
-- como homologação antes, com (uma vez, na branch `homologacao`, como dono do banco):
--
--   DO $$ BEGIN EXECUTE format('COMMENT ON DATABASE %I IS %L', current_database(), 'homologacao'); END $$;
--
-- A marca é o comentário do banco, e não um parâmetro (ALTER DATABASE ... SET
-- app.environment), porque no Neon o dono do banco não é superusuário e o
-- Postgres 15+ recusa parâmetros personalizados nesse caso.
-- A produção nunca recebe essa marca, então o script falha nela.
--
-- Uso (ver docs/operations/runbook.md, seção "Homologação"):
--   psql "<URL administrativa da branch>" -v ON_ERROR_STOP=1 \
--        -v homolog_password_hash='<hash argon2id>' -f scripts/homolog/anonymize.sql
--
-- Idempotente: pode rodar de novo depois de um novo reset da branch.

\set ON_ERROR_STOP on

BEGIN;

-- 1. Trava: só roda num banco marcado como homologação.
DO $$
BEGIN
  IF coalesce(shobj_description((SELECT oid FROM pg_database WHERE datname = current_database()), 'pg_database'), '') <> 'homologacao' THEN
    RAISE EXCEPTION 'Recusado: este banco não está marcado como homologação (comentário do banco). Nada foi alterado.';
  END IF;
END $$;

-- 2. Hash da senha de homologação é obrigatório (gerado por
--    scripts/homolog/hash-password.mjs). Sem ele, o script para.
SELECT set_config('homolog.password_hash', :'homolog_password_hash', true);
DO $$
BEGIN
  IF current_setting('homolog.password_hash', true) !~ '^\$argon2id\$' THEN
    RAISE EXCEPTION 'Recusado: informe -v homolog_password_hash com um hash argon2id.';
  END IF;
END $$;

-- 3. O RLS não pode filtrar este script em silêncio.
--    - As tabelas usam FORCE ROW LEVEL SECURITY, que só vale para o dono da
--      tabela. Dentro desta transação, o FORCE é desligado nas tabelas cujo
--      dono é o papel da URL administrativa, e no fim é religado. Se algo
--      falhar, o ROLLBACK desfaz também essa mudança.
--    - Nas tabelas de outro dono o FORCE não se aplica a este papel, que então
--      precisa de BYPASSRLS (no Neon, os papéis criados pelo console têm).
--      Sem nenhuma das duas condições, o script para antes de alterar dados.
--    - Com row_security off, o Postgres dá erro em vez de atualizar zero
--      linhas se o papel ainda assim não puder ignorar as políticas.
--    Use a URL administrativa (DIRECT_URL) da branch, nunca a de erp_mafa_app.
CREATE TEMP TABLE _forced_tables ON COMMIT DROP AS
  SELECT c.relname::text AS name
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relforcerowsecurity
    AND c.relname IN ('customers', 'suppliers', 'users', 'refresh_tokens', 'invitations',
                      'sale_receipt_links', 'payment_methods', 'import_rows', 'audit_logs')
    AND pg_has_role(current_user, c.relowner, 'MEMBER');
DO $$
DECLARE t text;
BEGIN
  IF NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    SELECT string_agg(c.relname || ' (dono: ' || pg_get_userbyid(c.relowner) || ')', ', ') INTO t
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND NOT pg_has_role(current_user, c.relowner, 'MEMBER');
    IF t IS NOT NULL THEN
      RAISE EXCEPTION 'Recusado: o papel % não é dono destas tabelas com RLS e não tem BYPASSRLS: %. Use a URL do dono das tabelas. Nada foi alterado.', current_user, t;
    END IF;
  END IF;
  FOR t IN SELECT name FROM _forced_tables LOOP
    EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
SET LOCAL row_security = off;

-- 4. Clientes: dados de contato fictícios e determinísticos (o mesmo cliente
--    recebe sempre os mesmos valores). O aniversário mantém dia e mês
--    plausíveis para testar campanhas de aniversário, mas não é o real.
UPDATE customers SET
  name       = 'Cliente ' || upper(left(id::text, 8)),
  email      = CASE WHEN email IS NULL THEN NULL ELSE 'cliente-' || left(id::text, 8) || '@homologacao.invalid' END,
  whatsapp   = CASE WHEN whatsapp IS NULL THEN NULL ELSE '+5511900' || lpad((abs(hashtext(id::text)) % 100000)::text, 5, '0') END,
  phone      = CASE WHEN phone IS NULL THEN NULL ELSE '+5511300' || lpad((abs(hashtext(id::text || 'p')) % 100000)::text, 5, '0') END,
  instagram  = CASE WHEN instagram IS NULL THEN NULL ELSE '@cliente_' || left(id::text, 8) END,
  birth_date = CASE WHEN birth_date IS NULL THEN NULL ELSE date '1990-01-01' + (abs(hashtext(id::text || 'b')) % 365) END;

-- 5. Fornecedores: o nome da empresa fica; contato e documento saem.
UPDATE suppliers SET
  contact_name = CASE WHEN contact_name IS NULL THEN NULL ELSE 'Contato ' || upper(left(id::text, 8)) END,
  email        = CASE WHEN email IS NULL THEN NULL ELSE 'fornecedor-' || left(id::text, 8) || '@homologacao.invalid' END,
  phone        = CASE WHEN phone IS NULL THEN NULL ELSE '+5511310' || lpad((abs(hashtext(id::text)) % 100000)::text, 5, '0') END,
  whatsapp     = CASE WHEN whatsapp IS NULL THEN NULL ELSE '+5511910' || lpad((abs(hashtext(id::text || 'w')) % 100000)::text, 5, '0') END,
  document     = NULL;

-- 6. Equipe (decisão D6 da Fase 1): usuários e papéis ficam, para testar as
--    permissões reais; todas as senhas viram a senha de homologação.
UPDATE users SET password_hash = current_setting('homolog.password_hash');

-- 7. Sessões, convites e links públicos da produção não valem aqui.
DELETE FROM refresh_tokens;
DELETE FROM invitations;
UPDATE sale_receipt_links SET revoked_at = now() WHERE revoked_at IS NULL;

-- 8. Chave Pix pode ser CPF, e-mail ou telefone de uma pessoa.
UPDATE payment_methods SET
  pix_key           = CASE WHEN pix_key IS NULL THEN NULL ELSE 'homologacao@pix.invalid' END,
  pix_merchant_name = CASE WHEN pix_merchant_name IS NULL THEN NULL ELSE 'MAFA HOMOLOGACAO' END;

-- 9. Cópias brutas de planilhas importadas e fotos de antes/depois da
--    auditoria podem conter dados de clientes e fornecedores.
UPDATE import_rows SET raw_data = '{"anonimizado": true}'::jsonb;
UPDATE audit_logs SET
  before_data = CASE WHEN before_data IS NULL THEN NULL ELSE '{"anonimizado": true}'::jsonb END,
  after_data  = CASE WHEN after_data  IS NULL THEN NULL ELSE '{"anonimizado": true}'::jsonb END
WHERE entity_type IN ('customer', 'supplier', 'user', 'invitation', 'membership', 'payment_method', 'import_job', 'company');

-- 10. Religa o FORCE ROW LEVEL SECURITY onde ele estava ligado.
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT name FROM _forced_tables LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

COMMIT;

\echo 'Anonimização concluída. Rode scripts/homolog/verify.sql para conferir.'
