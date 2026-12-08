-- Fase 3, PR-E (ADR-0021, itens 2 e 3; ADR-0014): adiantamento do cliente
-- como obrigação de entrega e novas origens de caixa. Só adições.
ALTER TYPE "FinancialTransactionOriginType" ADD VALUE 'customer_advance';
ALTER TYPE "FinancialTransactionOriginType" ADD VALUE 'customer_refund';

CREATE TYPE "CustomerAdvanceMovementType" AS ENUM ('credit', 'consume', 'refund', 'refund_after_sale');

CREATE TABLE "customer_advances" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_advances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_advances_balance_check" CHECK ("balance" >= 0)
);

CREATE UNIQUE INDEX "customer_advances_sale_id_key" ON "customer_advances"("sale_id");
CREATE INDEX "customer_advances_company_id_created_at_idx" ON "customer_advances"("company_id", "created_at");

ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_advances" ADD CONSTRAINT "customer_advances_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "customer_advance_movements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "customer_advance_id" UUID NOT NULL,
    "type" "CustomerAdvanceMovementType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "fee_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "financial_account_id" UUID,
    "payment_method_id" UUID,
    "reason" TEXT,
    "reference" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "customer_advance_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_advance_movements_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "customer_advance_movements_fee_check" CHECK ("fee_amount" >= 0 AND "fee_amount" <= "amount")
);

CREATE INDEX "customer_advance_movements_company_id_customer_advance_id_idx" ON "customer_advance_movements"("company_id", "customer_advance_id");
CREATE INDEX "customer_advance_movements_company_id_type_occurred_at_idx" ON "customer_advance_movements"("company_id", "type", "occurred_at");

ALTER TABLE "customer_advance_movements" ADD CONSTRAINT "customer_advance_movements_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_advance_movements" ADD CONSTRAINT "customer_advance_movements_customer_advance_id_fkey" FOREIGN KEY ("customer_advance_id") REFERENCES "customer_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer_advance_movements" ADD CONSTRAINT "customer_advance_movements_financial_account_id_fkey" FOREIGN KEY ("financial_account_id") REFERENCES "financial_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Movimento é imutável (como financial_transactions): o papel da aplicação
-- só lê e insere.
GRANT SELECT, INSERT, UPDATE ON "customer_advances" TO erp_mafa_app;
GRANT SELECT, INSERT ON "customer_advance_movements" TO erp_mafa_app;

ALTER TABLE "customer_advances" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_advances" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "customer_advances" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "customer_advance_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_advance_movements" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "customer_advance_movements" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
