-- Limite de requisições compartilhado entre instâncias (ADR-0016, decisão D4).
-- Tabela de infraestrutura: guarda só chaves com hash e contagens, sem
-- company_id e sem dado pessoal. Por isso não tem RLS.
CREATE TABLE "rate_limit_buckets" (
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rate_limit_buckets_pkey" PRIMARY KEY ("key","window_start")
);

CREATE INDEX "rate_limit_buckets_window_start_idx" ON "rate_limit_buckets"("window_start");

GRANT SELECT, INSERT, UPDATE, DELETE ON "rate_limit_buckets" TO erp_mafa_app;
