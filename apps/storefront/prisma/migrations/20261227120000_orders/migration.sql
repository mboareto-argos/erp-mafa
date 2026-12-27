-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('creating', 'awaiting_payment', 'paid', 'payment_failed', 'preparing', 'shipped', 'delivered', 'cancelled');

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "number" INTEGER,
    "email" TEXT,
    "status" "order_status" NOT NULL DEFAULT 'creating',
    "items" JSONB NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "link_version" INTEGER NOT NULL DEFAULT 1,
    "link_token_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),
    "paid_at" TIMESTAMPTZ(3),
    "shipped_at" TIMESTAMPTZ(3),
    "delivered_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "synced_at" TIMESTAMPTZ(3),
    "returned_at" TIMESTAMPTZ(3),
    "under_review" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_returns" (
    "token_hash" TEXT NOT NULL,
    "order_id" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_returns_pkey" PRIMARY KEY ("token_hash")
);

-- CreateTable
CREATE TABLE "order_emails" (
    "order_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "first_try_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "order_emails_pkey" PRIMARY KEY ("order_id","kind")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "orders_link_token_hash_key" ON "orders"("link_token_hash");

-- CreateIndex
CREATE INDEX "orders_email_status_idx" ON "orders"("email", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_returns_order_id_sequence_key" ON "payment_returns"("order_id", "sequence");

-- CreateIndex
CREATE INDEX "rate_limits_expires_at_idx" ON "rate_limits"("expires_at");

-- AddForeignKey
ALTER TABLE "payment_returns" ADD CONSTRAINT "payment_returns_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_emails" ADD CONSTRAINT "order_emails_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
