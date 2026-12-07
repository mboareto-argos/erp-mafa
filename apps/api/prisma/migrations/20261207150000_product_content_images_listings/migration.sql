-- Fase 2, PR-C: conteúdo comercial, fotos com papel e ordem e publicação por
-- canal (ADR-0009, itens 2 e 4; ADR-0019, item 2). Tudo aditivo: o código
-- antigo continua funcionando com o banco migrado.

-- CreateEnum
CREATE TYPE "ProductGender" AS ENUM ('masculino', 'feminino', 'compartilhavel');

-- CreateEnum
CREATE TYPE "ProductImageRole" AS ENUM ('frasco', 'ambiente_claro', 'ambiente_escuro');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "arabic_name" TEXT,
ADD COLUMN     "fragrance_line_id" UUID,
ADD COLUMN     "gender" "ProductGender",
ADD COLUMN     "long_description" TEXT,
ADD COLUMN     "short_description" TEXT,
ADD COLUMN     "slug" TEXT;

-- CreateTable
CREATE TABLE "fragrance_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" UUID,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "fragrance_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_images" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "role" "ProductImageRole" NOT NULL,
    "position" INTEGER NOT NULL,
    "alt_text" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" UUID,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "product_images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_channel_listings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "channel" "IntegrationChannel" NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "product_channel_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "variant_channel_listings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_variant_id" UUID NOT NULL,
    "channel" "IntegrationChannel" NOT NULL,
    "published" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "variant_channel_listings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fragrance_lines_company_id_name_key" ON "fragrance_lines"("company_id", "name");

-- CreateIndex
CREATE INDEX "product_images_company_id_product_id_position_idx" ON "product_images"("company_id", "product_id", "position");

-- CreateIndex
CREATE INDEX "product_channel_listings_company_id_channel_published_idx" ON "product_channel_listings"("company_id", "channel", "published");

-- CreateIndex
CREATE UNIQUE INDEX "product_channel_listings_company_id_product_id_channel_key" ON "product_channel_listings"("company_id", "product_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "variant_channel_listings_company_id_product_variant_id_chan_key" ON "variant_channel_listings"("company_id", "product_variant_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "products_company_id_slug_key" ON "products"("company_id", "slug");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_fragrance_line_id_fkey" FOREIGN KEY ("fragrance_line_id") REFERENCES "fragrance_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fragrance_lines" ADD CONSTRAINT "fragrance_lines_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_channel_listings" ADD CONSTRAINT "product_channel_listings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_channel_listings" ADD CONSTRAINT "product_channel_listings_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "variant_channel_listings" ADD CONSTRAINT "variant_channel_listings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "variant_channel_listings" ADD CONSTRAINT "variant_channel_listings_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Slug só com letras minúsculas sem acento, números e hífen entre palavras.
ALTER TABLE "products"
  ADD CONSTRAINT "products_slug_format" CHECK ("slug" IS NULL OR "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

ALTER TABLE "product_images"
  ADD CONSTRAINT "product_images_position_non_negative" CHECK ("position" >= 0);

-- A foto principal atual (products.image_url) vira a primeira foto do
-- produto, com papel "frasco". products usa FORCE ROW LEVEL SECURITY: o dono
-- desliga o FORCE só durante a leitura, dentro da transação da migration. As
-- tabelas novas ainda não têm RLS neste ponto.
DO $$
BEGIN
  ALTER TABLE "products" NO FORCE ROW LEVEL SECURITY;
  INSERT INTO "product_images" ("id", "company_id", "product_id", "url", "role", "position", "updated_at")
  SELECT gen_random_uuid(), p."company_id", p."id", p."image_url", 'frasco', 0, CURRENT_TIMESTAMP
  FROM "products" p
  WHERE p."image_url" IS NOT NULL AND p."deleted_at" IS NULL;
  ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
END $$;

-- Isolamento multiempresa nas tabelas novas (TA-DATA-005), igual às demais.
GRANT SELECT, INSERT, UPDATE, DELETE ON "fragrance_lines", "product_images", "product_channel_listings", "variant_channel_listings" TO erp_mafa_app;

ALTER TABLE "fragrance_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fragrance_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "fragrance_lines" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "product_images" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_images" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_images" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "product_channel_listings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_channel_listings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "product_channel_listings" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "variant_channel_listings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "variant_channel_listings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "variant_channel_listings" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
