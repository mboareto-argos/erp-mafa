-- Fase 3, PR-C (ADR-0018, itens 2, 3 e 5): promoções com período por
-- variação e canal. Tabela nova, sem preenchimento.

-- CreateTable
CREATE TABLE "product_promotions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_variant_id" UUID NOT NULL,
    "channel" "PriceChannel" NOT NULL,
    "promo_price" DECIMAL(14,2) NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" UUID,
    CONSTRAINT "product_promotions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_promotions_company_id_product_variant_id_starts_at_idx" ON "product_promotions"("company_id", "product_variant_id", "starts_at");

-- AddForeignKey
ALTER TABLE "product_promotions" ADD CONSTRAINT "product_promotions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_promotions" ADD CONSTRAINT "product_promotions_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preço positivo e período com fim depois do início. A não sobreposição é
-- conferida pela API com trava na variação, dentro da transação.
ALTER TABLE "product_promotions"
  ADD CONSTRAINT "product_promotions_price_positive" CHECK ("promo_price" > 0),
  ADD CONSTRAINT "product_promotions_period" CHECK ("ends_at" > "starts_at");

-- Acesso do papel da aplicação e isolamento por empresa
GRANT SELECT, INSERT, UPDATE ON "product_promotions" TO erp_mafa_app;

ALTER TABLE "product_promotions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_promotions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_promotions" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
