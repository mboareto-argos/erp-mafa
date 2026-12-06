-- Credenciais de canal (ADR-0008; Fase 1, PR-D).

-- CreateEnum
CREATE TYPE "IntegrationChannel" AS ENUM ('site');

-- CreateTable
CREATE TABLE "integration_clients" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "channel" "IntegrationChannel" NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "scopes" TEXT[],
    "last_used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "revoked_at" TIMESTAMP(3),
    "revoked_by" UUID,

    CONSTRAINT "integration_clients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "integration_clients_prefix_key" ON "integration_clients"("prefix");

-- CreateIndex
CREATE INDEX "integration_clients_company_id_idx" ON "integration_clients"("company_id");

-- AddForeignKey
ALTER TABLE "integration_clients" ADD CONSTRAINT "integration_clients_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_clients" ADD CONSTRAINT "integration_clients_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_clients" ADD CONSTRAINT "integration_clients_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Exceção documentada ao RLS (decisão D3, como sale_receipt_links e
-- invitations): a credencial chega sem empresa no contexto e é localizada
-- pelo prefixo público. O isolamento vem das consultas da gestão, sempre
-- filtradas pela empresa do token, e dos testes de canal. Sem DELETE: a
-- credencial é revogada, nunca apagada (regra de integridade nº 9).
GRANT SELECT, INSERT, UPDATE ON "integration_clients" TO erp_mafa_app;
