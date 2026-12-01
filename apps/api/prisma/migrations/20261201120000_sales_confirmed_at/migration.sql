-- Fase 1, N2 (ADR-0005/ADR-0012): data de confirmação da venda, usada pelos
-- relatórios e pela DRE no lugar de created_at.

-- AlterTable
ALTER TABLE "sales" ADD COLUMN "confirmed_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "sales_company_id_confirmed_at_idx" ON "sales"("company_id", "confirmed_at");

-- Preenchimento das vendas existentes (decisão D1 da Fase 1): a data do
-- evento "sale.confirmed" da auditoria; sem esse evento, a data de criação.
-- Vale para vendas confirmadas ou devolvidas e para canceladas que chegaram a
-- ser confirmadas.
--
-- sales e audit_logs usam FORCE ROW LEVEL SECURITY. O dono das tabelas (papel
-- que roda as migrations) desliga o FORCE só durante o preenchimento, dentro
-- de um único bloco atômico: se algo falhar, o FORCE volta junto.
DO $$
BEGIN
  ALTER TABLE "sales" NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE "audit_logs" NO FORCE ROW LEVEL SECURITY;

  UPDATE "sales" s
  SET "confirmed_at" = coalesce(a.confirmed_at, s."created_at")
  FROM (
    SELECT s2."id",
           (SELECT min(al."created_at")
              FROM "audit_logs" al
             WHERE al."company_id" = s2."company_id"
               AND al."entity_type" = 'sale'
               AND al."action" = 'sale.confirmed'
               AND al."entity_id" = s2."id"::text) AS confirmed_at
    FROM "sales" s2
  ) a
  WHERE a."id" = s."id"
    AND (
      s."status" IN ('confirmed', 'partially_returned', 'returned')
      OR a.confirmed_at IS NOT NULL
    );

  ALTER TABLE "sales" FORCE ROW LEVEL SECURITY;
  ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
END $$;
