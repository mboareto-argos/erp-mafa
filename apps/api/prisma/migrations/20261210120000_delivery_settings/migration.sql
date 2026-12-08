-- Fase 3, PR-B (ADR-0011; D15, D20): prazo, custo logístico estimado e área
-- atendida por faixas de CEP.

-- AlterTable
ALTER TABLE "companies"
  ADD COLUMN "delivery_min_days" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "delivery_max_days" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "logistics_cost_estimate" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "companies"
  ADD CONSTRAINT "companies_delivery_days_range" CHECK ("delivery_min_days" >= 1 AND "delivery_max_days" >= "delivery_min_days"),
  ADD CONSTRAINT "companies_logistics_cost_non_negative" CHECK ("logistics_cost_estimate" >= 0);

-- CreateTable
CREATE TABLE "delivery_areas" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "city" TEXT NOT NULL,
    "state" CHAR(2) NOT NULL,
    "cep_start" CHAR(8) NOT NULL,
    "cep_end" CHAR(8) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    CONSTRAINT "delivery_areas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_areas_company_id_cep_start_idx" ON "delivery_areas"("company_id", "cep_start");

-- AddForeignKey
ALTER TABLE "delivery_areas" ADD CONSTRAINT "delivery_areas_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "delivery_areas"
  ADD CONSTRAINT "delivery_areas_cep_format" CHECK ("cep_start" ~ '^[0-9]{8}$' AND "cep_end" ~ '^[0-9]{8}$' AND "cep_start" <= "cep_end"),
  ADD CONSTRAINT "delivery_areas_state_format" CHECK ("state" ~ '^[A-Z]{2}$');

-- Valores iniciais das empresas que já existem (hoje, a MAFA): custo
-- logístico de R$ 15,00 (decisão do proprietário de 08/12/2026) e as 7
-- cidades do ABC Paulista (D15), pelas faixas de CEP dos Correios. As faixas
-- podem ser revistas na tela de configurações. Empresas novas começam sem
-- área atendida e com custo zero.
UPDATE "companies" SET "logistics_cost_estimate" = 15.00;

INSERT INTO "delivery_areas" ("id", "company_id", "city", "state", "cep_start", "cep_end")
SELECT gen_random_uuid(), c."id", a.city, 'SP', a.cep_start, a.cep_end
FROM "companies" c
CROSS JOIN (VALUES
  ('Santo André',           '09000001', '09299999'),
  ('Mauá',                  '09300001', '09399999'),
  ('Ribeirão Pires',        '09400001', '09449999'),
  ('Rio Grande da Serra',   '09450001', '09499999'),
  ('São Caetano do Sul',    '09500001', '09599999'),
  ('São Bernardo do Campo', '09600001', '09899999'),
  ('Diadema',               '09900001', '09999999')
) AS a(city, cep_start, cep_end);

-- Acesso do papel da aplicação e isolamento por empresa (o preenchimento
-- acima vem antes do FORCE, porque o dono não tem política).
GRANT SELECT, INSERT, UPDATE, DELETE ON "delivery_areas" TO erp_mafa_app;

ALTER TABLE "delivery_areas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "delivery_areas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "delivery_areas" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
