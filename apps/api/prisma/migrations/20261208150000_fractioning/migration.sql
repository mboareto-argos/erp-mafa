
-- CreateEnum
CREATE TYPE "OpenBottleStatus" AS ENUM ('open', 'exhausted');

-- CreateEnum
CREATE TYPE "FractioningType" AS ENUM ('fraction', 'reversal');

-- AlterEnum
ALTER TYPE "StockMovementOriginType" ADD VALUE 'fractioning';

-- CreateTable
CREATE TABLE "open_bottles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_variant_id" UUID NOT NULL,
    "original_ml" DECIMAL(10,2) NOT NULL,
    "remaining_ml" DECIMAL(10,2) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "status" "OpenBottleStatus" NOT NULL DEFAULT 'open',
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "open_bottles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fractionings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "open_bottle_id" UUID NOT NULL,
    "type" "FractioningType" NOT NULL,
    "decant_variant_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "decant_ml" DECIMAL(10,2),
    "volume_ml" DECIMAL(10,2) NOT NULL,
    "loss_ml" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "loss_reason" TEXT,
    "unit_cost" DECIMAL(14,4),
    "loss_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "packaging" JSONB NOT NULL DEFAULT '[]',
    "reversed_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    CONSTRAINT "fractionings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "open_bottles_company_id_product_variant_id_status_idx" ON "open_bottles"("company_id", "product_variant_id", "status");

-- CreateIndex
CREATE INDEX "fractionings_company_id_open_bottle_id_idx" ON "fractionings"("company_id", "open_bottle_id");

-- AddForeignKey
ALTER TABLE "open_bottles" ADD CONSTRAINT "open_bottles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "open_bottles" ADD CONSTRAINT "open_bottles_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fractionings" ADD CONSTRAINT "fractionings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fractionings" ADD CONSTRAINT "fractionings_open_bottle_id_fkey" FOREIGN KEY ("open_bottle_id") REFERENCES "open_bottles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fractionings" ADD CONSTRAINT "fractionings_decant_variant_id_fkey" FOREIGN KEY ("decant_variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fractionings" ADD CONSTRAINT "fractionings_reversed_id_fkey" FOREIGN KEY ("reversed_id") REFERENCES "fractionings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- O volume do frasco aberto nunca fica negativo nem passa do original
ALTER TABLE "open_bottles"
  ADD CONSTRAINT "open_bottles_remaining_range" CHECK ("remaining_ml" >= 0 AND "remaining_ml" <= "original_ml"),
  ADD CONSTRAINT "open_bottles_original_positive" CHECK ("original_ml" > 0);

ALTER TABLE "fractionings"
  ADD CONSTRAINT "fractionings_quantity_non_negative" CHECK ("quantity" >= 0),
  ADD CONSTRAINT "fractionings_loss_non_negative" CHECK ("loss_ml" >= 0 AND "loss_cost" >= 0),
  ADD CONSTRAINT "fractionings_reversal_has_origin" CHECK (("type" = 'reversal') = ("reversed_id" IS NOT NULL));

-- Acesso do papel da aplicação e isolamento por empresa
GRANT SELECT, INSERT, UPDATE, DELETE ON "open_bottles", "fractionings" TO erp_mafa_app;

ALTER TABLE "open_bottles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "open_bottles" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "open_bottles" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "fractionings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fractionings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "fractionings" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
