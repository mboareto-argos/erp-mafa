-- Confere a anonimização da HOMOLOGAÇÃO. Toda linha de "pendentes" precisa ser 0.
--   psql "<URL administrativa da branch>" -f scripts/homolog/verify.sql
--
-- Só lê dados. Como as tabelas usam FORCE ROW LEVEL SECURITY, o FORCE é
-- desligado (nas tabelas deste papel) dentro de uma transação que termina em
-- ROLLBACK, então nada muda. Nas de outro dono, o papel precisa de BYPASSRLS.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relforcerowsecurity
             AND c.relname IN ('customers', 'suppliers', 'users', 'refresh_tokens', 'invitations',
                               'sale_receipt_links', 'payment_methods', 'import_rows', 'audit_logs')
             AND pg_has_role(current_user, c.relowner, 'MEMBER') LOOP
    EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
SET LOCAL row_security = off;

SELECT 'marca de homologacao' AS verificacao,
       CASE WHEN coalesce(shobj_description((SELECT oid FROM pg_database WHERE datname = current_database()), 'pg_database'), '') = 'homologacao' THEN 0 ELSE 1 END AS pendentes
UNION ALL
SELECT 'clientes com e-mail real', count(*) FROM customers
 WHERE email IS NOT NULL AND email NOT LIKE '%@homologacao.invalid'
UNION ALL
SELECT 'clientes com nome real', count(*) FROM customers
 WHERE name NOT LIKE 'Cliente %'
UNION ALL
SELECT 'clientes com WhatsApp ou telefone real', count(*) FROM customers
 WHERE (whatsapp IS NOT NULL AND whatsapp NOT LIKE '+5511900%')
    OR (phone IS NOT NULL AND phone NOT LIKE '+5511300%')
UNION ALL
SELECT 'fornecedores com contato real', count(*) FROM suppliers
 WHERE document IS NOT NULL
    OR (email IS NOT NULL AND email NOT LIKE '%@homologacao.invalid')
UNION ALL
SELECT 'usuarios com mais de uma senha', greatest((SELECT count(DISTINCT password_hash) FROM users) - 1, 0)
UNION ALL
SELECT 'sessoes e convites', (SELECT count(*) FROM refresh_tokens) + (SELECT count(*) FROM invitations)
UNION ALL
SELECT 'links publicos de recibo ativos', count(*) FROM sale_receipt_links WHERE revoked_at IS NULL
UNION ALL
SELECT 'chaves Pix reais', count(*) FROM payment_methods
 WHERE pix_key IS NOT NULL AND pix_key <> 'homologacao@pix.invalid'
UNION ALL
SELECT 'linhas de importacao com dados brutos', count(*) FROM import_rows
 WHERE raw_data <> '{"anonimizado": true}'::jsonb;

ROLLBACK;
