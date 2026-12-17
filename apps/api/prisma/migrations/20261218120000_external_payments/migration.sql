-- Fase 4, PR-B (ADR-0007; plano da Fase 4, D23 a D31): pagamento externo pelo
-- provedor, sem provedor real ainda (o adaptador da InfinitePay é o PR-C).
-- Só cria tipos e tabelas novas; nada existente muda.

-- CreateEnum
CREATE TYPE "PaymentProviderId" AS ENUM ('fake', 'infinitepay');

-- CreateEnum
CREATE TYPE "ExternalPaymentStatus" AS ENUM ('pending', 'approved', 'refused', 'expired', 'refunded', 'partially_refunded', 'chargeback');

-- CreateEnum
CREATE TYPE "ExternalPaymentMethod" AS ENUM ('pix', 'credit_card');

-- CreateTable
CREATE TABLE "payment_provider_accounts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "provider" "PaymentProviderId" NOT NULL,
    "payment_method_id" UUID NOT NULL,
    "settlement_account_id" UUID NOT NULL,
    "fee_schedule" JSONB NOT NULL,
    "max_installments" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_provider_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_payments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "provider" "PaymentProviderId" NOT NULL,
    "online_order_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "external_id" TEXT,
    "checkout_url" TEXT,
    "status" "ExternalPaymentStatus" NOT NULL DEFAULT 'pending',
    "method" "ExternalPaymentMethod",
    "installments" INTEGER,
    "amount" DECIMAL(14,2) NOT NULL,
    "paid_amount" DECIMAL(14,2),
    "fee_amount" DECIMAL(14,2),
    "fee_estimated" BOOLEAN NOT NULL DEFAULT false,
    "net_amount" DECIMAL(14,2),
    "refunded_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "divergence" TEXT,
    "last_error" TEXT,
    "provider_data" JSONB,
    "expires_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "settled_at" TIMESTAMP(3),
    "advance_movement_id" UUID,
    "settlement_transfer_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_provider_accounts_company_id_provider_key" ON "payment_provider_accounts"("company_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "external_payments_advance_movement_id_key" ON "external_payments"("advance_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_payments_settlement_transfer_id_key" ON "external_payments"("settlement_transfer_id");

-- CreateIndex
CREATE INDEX "external_payments_company_id_online_order_id_idx" ON "external_payments"("company_id", "online_order_id");

-- CreateIndex
CREATE INDEX "external_payments_company_id_status_idx" ON "external_payments"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "external_payments_company_id_provider_external_id_key" ON "external_payments"("company_id", "provider", "external_id");

-- AddForeignKey
ALTER TABLE "payment_provider_accounts" ADD CONSTRAINT "payment_provider_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_provider_accounts" ADD CONSTRAINT "payment_provider_accounts_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_provider_accounts" ADD CONSTRAINT "payment_provider_accounts_settlement_account_id_fkey" FOREIGN KEY ("settlement_account_id") REFERENCES "financial_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_payments" ADD CONSTRAINT "external_payments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_payments" ADD CONSTRAINT "external_payments_online_order_id_fkey" FOREIGN KEY ("online_order_id") REFERENCES "online_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Valores nunca negativos, parcelas entre 1 e 12 e no máximo uma cobrança
-- pendente por pedido (duas chamadas simultâneas não criam duas cobranças).
ALTER TABLE "payment_provider_accounts" ADD CONSTRAINT "payment_provider_accounts_max_installments_check"
  CHECK ("max_installments" BETWEEN 1 AND 12);
ALTER TABLE "external_payments" ADD CONSTRAINT "external_payments_amounts_check"
  CHECK ("amount" > 0 AND ("paid_amount" IS NULL OR "paid_amount" >= 0)
     AND ("fee_amount" IS NULL OR "fee_amount" >= 0) AND "refunded_amount" >= 0);
ALTER TABLE "external_payments" ADD CONSTRAINT "external_payments_installments_check"
  CHECK ("installments" IS NULL OR "installments" BETWEEN 1 AND 12);
CREATE UNIQUE INDEX "external_payments_one_pending_per_order"
  ON "external_payments"("online_order_id") WHERE "status" = 'pending';

GRANT SELECT, INSERT, UPDATE ON "payment_provider_accounts" TO erp_mafa_app;
GRANT SELECT, INSERT, UPDATE ON "external_payments" TO erp_mafa_app;

ALTER TABLE "payment_provider_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_provider_accounts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_provider_accounts" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "external_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "external_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "external_payments" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
