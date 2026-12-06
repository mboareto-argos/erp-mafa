-- Banco do site (ADR-0015). Só a tabela técnica de versão, sem dado de negócio.
CREATE TABLE "schema_info" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schema_info_pkey" PRIMARY KEY ("key")
);

INSERT INTO "schema_info" ("key", "value") VALUES ('fase', '1');
