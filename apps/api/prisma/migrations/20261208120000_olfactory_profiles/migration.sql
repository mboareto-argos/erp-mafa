
-- CreateEnum
CREATE TYPE "OlfactoryTermKind" AS ENUM ('family', 'sensation', 'context', 'axis', 'accord', 'note');

-- CreateEnum
CREATE TYPE "OlfactoryNoteLayer" AS ENUM ('saida', 'coracao', 'fundo');

-- CreateEnum
CREATE TYPE "OlfactoryProfileStatus" AS ENUM ('em_revisao', 'aprovada');

-- CreateEnum
CREATE TYPE "OlfactoryReferenceType" AS ENUM ('inspiracao_documentada', 'similaridade_validada', 'caracteristicas_compartilhadas');

-- CreateTable
CREATE TABLE "olfactory_terms" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "kind" "OlfactoryTermKind" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "group_code" TEXT,
    "color" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" UUID,
    CONSTRAINT "olfactory_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "olfactory_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "family_id" UUID,
    "fixation" INTEGER,
    "projection" INTEGER,
    "status" "OlfactoryProfileStatus" NOT NULL DEFAULT 'em_revisao',
    "notes_undisclosed" BOOLEAN NOT NULL DEFAULT false,
    "tagline" TEXT,
    "story" TEXT,
    "persona" TEXT,
    "journey_top" TEXT,
    "journey_heart" TEXT,
    "journey_base" TEXT,
    "if_fabric" TEXT,
    "if_hour" TEXT,
    "if_place" TEXT,
    "if_sound" TEXT,
    "aura_colors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    CONSTRAINT "olfactory_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "olfactory_profile_items" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "kind" "OlfactoryTermKind" NOT NULL,
    "layer" "OlfactoryNoteLayer",
    "value" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "olfactory_profile_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "olfactory_references" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "type" "OlfactoryReferenceType" NOT NULL,
    "name" TEXT NOT NULL,
    "brand" TEXT,
    "comment" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "olfactory_references_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "olfactory_terms_company_id_kind_position_idx" ON "olfactory_terms"("company_id", "kind", "position");

-- CreateIndex
CREATE UNIQUE INDEX "olfactory_terms_company_id_kind_code_key" ON "olfactory_terms"("company_id", "kind", "code");

-- CreateIndex
CREATE UNIQUE INDEX "olfactory_profiles_product_id_key" ON "olfactory_profiles"("product_id");

-- CreateIndex
CREATE INDEX "olfactory_profiles_company_id_status_idx" ON "olfactory_profiles"("company_id", "status");

-- CreateIndex
CREATE INDEX "olfactory_profile_items_company_id_term_id_idx" ON "olfactory_profile_items"("company_id", "term_id");

-- CreateIndex
CREATE UNIQUE INDEX "olfactory_profile_items_profile_id_term_id_key" ON "olfactory_profile_items"("profile_id", "term_id");

-- CreateIndex
CREATE INDEX "olfactory_references_company_id_profile_id_idx" ON "olfactory_references"("company_id", "profile_id");

-- AddForeignKey
ALTER TABLE "olfactory_terms" ADD CONSTRAINT "olfactory_terms_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_profiles" ADD CONSTRAINT "olfactory_profiles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_profiles" ADD CONSTRAINT "olfactory_profiles_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_profiles" ADD CONSTRAINT "olfactory_profiles_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "olfactory_terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_profile_items" ADD CONSTRAINT "olfactory_profile_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_profile_items" ADD CONSTRAINT "olfactory_profile_items_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "olfactory_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_profile_items" ADD CONSTRAINT "olfactory_profile_items_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "olfactory_terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_references" ADD CONSTRAINT "olfactory_references_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "olfactory_references" ADD CONSTRAINT "olfactory_references_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "olfactory_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Escalas do protótipo (ADR-0019, item 4)
ALTER TABLE "olfactory_profiles"
  ADD CONSTRAINT "olfactory_profiles_fixation_range" CHECK ("fixation" BETWEEN 1 AND 5),
  ADD CONSTRAINT "olfactory_profiles_projection_range" CHECK ("projection" BETWEEN 1 AND 5),
  ADD CONSTRAINT "olfactory_profiles_aura_colors_max" CHECK (cardinality("aura_colors") <= 3);

ALTER TABLE "olfactory_profile_items"
  ADD CONSTRAINT "olfactory_profile_items_value_range" CHECK (
    ("kind" = 'axis' AND "value" BETWEEN 0 AND 10)
    OR ("kind" IN ('context', 'accord') AND "value" BETWEEN 0 AND 100)
    OR ("kind" IN ('note', 'sensation') AND "value" IS NULL)
  ),
  ADD CONSTRAINT "olfactory_profile_items_layer_only_notes" CHECK (
    ("kind" = 'note') = ("layer" IS NOT NULL)
  ),
  ADD CONSTRAINT "olfactory_profile_items_kind_allowed" CHECK ("kind" <> 'family');

ALTER TABLE "olfactory_terms"
  ADD CONSTRAINT "olfactory_terms_code_format" CHECK ("code" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  ADD CONSTRAINT "olfactory_terms_color_format" CHECK ("color" IS NULL OR "color" ~ '^#[0-9a-f]{6}$');

-- Acesso do papel da aplicação e isolamento por empresa
GRANT SELECT, INSERT, UPDATE, DELETE ON "olfactory_terms", "olfactory_profiles", "olfactory_profile_items", "olfactory_references" TO erp_mafa_app;

ALTER TABLE "olfactory_terms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "olfactory_terms" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "olfactory_terms" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "olfactory_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "olfactory_profiles" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "olfactory_profiles" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "olfactory_profile_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "olfactory_profile_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "olfactory_profile_items" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

ALTER TABLE "olfactory_references" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "olfactory_references" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "olfactory_references" FOR ALL TO erp_mafa_app
  USING (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK (company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid);
