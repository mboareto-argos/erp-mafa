-- Fase 3, PR-F (ADR-0012; ADR-0022, itens 1, 5, 6, 7, 9 e 10; D16, D17):
-- pedido online ligado 1:1 a uma venda `site`, com histórico de estados.
-- Só adições.
CREATE TYPE "OnlineOrderStatus" AS ENUM ('awaiting_payment', 'paid', 'payment_failed', 'preparing', 'shipped', 'delivered', 'cancelled');
CREATE TYPE "OnlineOrderActor" AS ENUM ('channel', 'staff', 'system');
CREATE TYPE "SaleItemFulfillment" AS ENUM ('reserved', 'on_order');

ALTER TABLE "companies" ADD COLUMN "online_order_last_number" INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE "sale_items" ADD COLUMN "fulfillment" "SaleItemFulfillment";

CREATE TABLE "online_orders" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sale_id" UUID NOT NULL,
    "integration_client_id" UUID,
    "channel" "IntegrationChannel" NOT NULL,
    "number" INTEGER NOT NULL,
    "external_reference" TEXT NOT NULL,
    "status" "OnlineOrderStatus" NOT NULL DEFAULT 'awaiting_payment',
    "customer_name" TEXT NOT NULL,
    "customer_email" TEXT NOT NULL,
    "customer_whatsapp" TEXT NOT NULL,
    "customer_cpf" TEXT,
    "shipping_cep" TEXT NOT NULL,
    "shipping_street" TEXT NOT NULL,
    "shipping_number" TEXT NOT NULL,
    "shipping_complement" TEXT,
    "shipping_district" TEXT NOT NULL,
    "shipping_city" TEXT NOT NULL,
    "shipping_state" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "preparing_at" TIMESTAMP(3),
    "shipped_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "online_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "online_orders_number_check" CHECK ("number" > 1000),
    CONSTRAINT "online_orders_cep_check" CHECK ("shipping_cep" ~ '^[0-9]{8}$'),
    CONSTRAINT "online_orders_cpf_check" CHECK ("customer_cpf" IS NULL OR "customer_cpf" ~ '^[0-9]{11}$')
);

CREATE UNIQUE INDEX "online_orders_sale_id_key" ON "online_orders"("sale_id");
CREATE UNIQUE INDEX "online_orders_company_id_number_key" ON "online_orders"("company_id", "number");
CREATE UNIQUE INDEX "online_orders_company_id_channel_external_reference_key" ON "online_orders"("company_id", "channel", "external_reference");
CREATE INDEX "online_orders_company_id_status_created_at_idx" ON "online_orders"("company_id", "status", "created_at");

ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_integration_client_id_fkey" FOREIGN KEY ("integration_client_id") REFERENCES "integration_clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "online_order_status_changes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "online_order_id" UUID NOT NULL,
    "from_status" "OnlineOrderStatus",
    "to_status" "OnlineOrderStatus" NOT NULL,
    "actor" "OnlineOrderActor" NOT NULL,
    "changed_by" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "online_order_status_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "online_order_status_changes_company_id_online_order_id_crea_idx" ON "online_order_status_changes"("company_id", "online_order_id", "created_at");

ALTER TABLE "online_order_status_changes" ADD CONSTRAINT "online_order_status_changes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "online_order_status_changes" ADD CONSTRAINT "online_order_status_changes_online_order_id_fkey" FOREIGN KEY ("online_order_id") REFERENCES "online_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- O histórico é imutável: o papel da aplicação só lê e insere.
GRANT SELECT, INSERT, UPDATE ON "online_orders" TO erp_mafa_app;
GRANT SELECT, INSERT ON "online_order_status_changes" TO erp_mafa_app;

ALTER TABLE "online_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "online_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "online_orders" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "online_order_status_changes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "online_order_status_changes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "online_order_status_changes" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
