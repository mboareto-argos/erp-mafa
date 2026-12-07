-- Fase 2, PR-B: variações gerenciáveis e preço por canal (ADR-0009, ADR-0018,
-- ADR-0019). Tudo aditivo: o código antigo continua funcionando com o banco
-- migrado.

-- CreateEnum
CREATE TYPE "VariantType" AS ENUM ('frasco', 'decant', 'splash', 'spray', 'locao');

-- CreateEnum
CREATE TYPE "VariantStatus" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "PriceChannel" AS ENUM ('site');

-- AlterTable
ALTER TABLE "product_prices" ADD COLUMN     "channel" "PriceChannel";

-- AlterTable
ALTER TABLE "product_variants" ADD COLUMN     "status" "VariantStatus" NOT NULL DEFAULT 'active',
ADD COLUMN     "type" "VariantType",
ADD COLUMN     "volume_ml" DECIMAL(10,2);

ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_volume_ml_positive" CHECK ("volume_ml" IS NULL OR "volume_ml" > 0);

-- CreateIndex
CREATE INDEX "product_prices_company_id_product_variant_id_effective_from_idx" ON "product_prices"("company_id", "product_variant_id", "effective_from");

-- Decisão D3 da Fase 2: o custo médio e o preço passam a ser lidos por
-- variação. Toda linha do histórico sem variação recebe a única variação do
-- produto. Produto com mais de uma variação não existe antes desta migration
-- (não havia rota para criar), mas, por segurança, ele fica de fora.
-- product_prices usa FORCE ROW LEVEL SECURITY: o dono desliga o FORCE só
-- durante o preenchimento, dentro da transação da migration.
DO $$
BEGIN
  ALTER TABLE "product_prices" NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE "product_variants" NO FORCE ROW LEVEL SECURITY;
  UPDATE "product_prices" pp
  SET "product_variant_id" = v."id"
  FROM "product_variants" v
  WHERE pp."product_variant_id" IS NULL
    AND v."product_id" = pp."product_id"
    AND v."company_id" = pp."company_id"
    AND (SELECT count(*) FROM "product_variants" v2
          WHERE v2."product_id" = pp."product_id" AND v2."deleted_at" IS NULL) = 1
    AND v."deleted_at" IS NULL;
  ALTER TABLE "product_prices" FORCE ROW LEVEL SECURITY;
  ALTER TABLE "product_variants" FORCE ROW LEVEL SECURITY;
END $$;
