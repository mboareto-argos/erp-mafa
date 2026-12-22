-- Fase 4, PR-C (ADR-0024): segredos da conta no provedor, inbox dos avisos e
-- marca de estorno avisado. Só colunas opcionais e uma tabela nova.

-- CreateEnum
CREATE TYPE "PaymentNotificationStatus" AS ENUM ('received', 'processed', 'ignored', 'failed');

-- AlterTable
ALTER TABLE "payment_provider_accounts" ADD COLUMN "handle" TEXT,
ADD COLUMN "api_key" TEXT,
ADD COLUMN "webhook_token" TEXT;

-- AlterTable
ALTER TABLE "external_payments" ADD COLUMN "refund_notified_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "payment_notifications" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "provider" "PaymentProviderId" NOT NULL,
    "external_payment_id" UUID,
    "body_hash" TEXT NOT NULL,
    "event" TEXT,
    "fields" TEXT[],
    "status" "PaymentNotificationStatus" NOT NULL DEFAULT 'received',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "last_error" TEXT,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "payment_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_notifications_external_payment_id_idx" ON "payment_notifications"("external_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_notifications_company_id_provider_body_hash_key" ON "payment_notifications"("company_id", "provider", "body_hash");

-- AddForeignKey
ALTER TABLE "payment_notifications" ADD CONSTRAINT "payment_notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_notifications" ADD CONSTRAINT "payment_notifications_external_payment_id_fkey" FOREIGN KEY ("external_payment_id") REFERENCES "external_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE ON "payment_notifications" TO erp_mafa_app;

ALTER TABLE "payment_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_notifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_notifications" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
