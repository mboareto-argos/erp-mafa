-- Fase 2, PR-F (ADR-0019, item 6): liberação da publicação de referências a
-- marcas de terceiros no canal. Começa desligada em todas as empresas, até a
-- validação jurídica.
ALTER TABLE "companies" ADD COLUMN "publish_olfactory_references" BOOLEAN NOT NULL DEFAULT false;
