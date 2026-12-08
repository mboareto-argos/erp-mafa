-- Fase 3, PR-H (ADR-0013, ADR-0023; D21, D22): outbox de eventos e webhook
-- assinado por credencial de canal.

-- Endereço e segredo de assinatura do webhook, por credencial (D21). O segredo
-- fica legível porque a assinatura HMAC precisa dele; a API só o mostra uma
-- vez, ao configurar o endereço (ADR-0023).
ALTER TABLE "integration_clients"
  ADD COLUMN "webhook_url" TEXT,
  ADD COLUMN "webhook_secret" TEXT,
  ADD COLUMN "webhook_updated_at" TIMESTAMP(3),
  ADD CONSTRAINT "integration_clients_webhook_pair_check"
    CHECK (("webhook_url" IS NULL) = ("webhook_secret" IS NULL));

CREATE TYPE "OutboxEventStatus" AS ENUM ('pending', 'delivered', 'failed', 'discarded');

CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "integration_client_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "dedupe_key" TEXT,
    "status" "OutboxEventStatus" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_attempt_at" TIMESTAMP(3),
    "last_status_code" INTEGER,
    "last_error" TEXT,
    "delivered_at" TIMESTAMP(3),
    "failed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "outbox_events_attempts_check" CHECK ("attempts" >= 0)
);

CREATE INDEX "outbox_events_company_id_status_next_attempt_at_idx"
  ON "outbox_events"("company_id", "status", "next_attempt_at");
CREATE INDEX "outbox_events_company_id_status_created_at_idx"
  ON "outbox_events"("company_id", "status", "created_at");
-- Coalescência: no máximo um evento pendente por chave e destino. O evento só
-- carrega ids; quem recebe busca o estado atual.
CREATE UNIQUE INDEX "outbox_events_pending_dedupe_key"
  ON "outbox_events"("integration_client_id", "dedupe_key")
  WHERE "status" = 'pending' AND "dedupe_key" IS NOT NULL;

ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_integration_client_id_fkey"
  FOREIGN KEY ("integration_client_id") REFERENCES "integration_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE ON "outbox_events" TO erp_mafa_app;

ALTER TABLE "outbox_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "outbox_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "outbox_events" FOR ALL TO erp_mafa_app
  USING ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid)
  WITH CHECK ("company_id" = NULLIF(current_setting('app.current_company_id', true), '')::uuid);

-- catalog.updated de um produto, para cada credencial ativa com webhook e
-- escopo catalog:read. Usada pela aplicação e pelo gatilho de saldo, para
-- uma regra só. Fora de uma transação de empresa (scripts de manutenção sem
-- app.current_company_id) não grava nada.
CREATE FUNCTION enqueue_catalog_updated(p_company_id UUID, p_product_id UUID)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_slug TEXT;
BEGIN
  IF NULLIF(current_setting('app.current_company_id', true), '') IS NULL THEN
    RETURN;
  END IF;
  SELECT slug INTO v_slug FROM products
   WHERE id = p_product_id AND company_id = p_company_id;
  IF v_slug IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO outbox_events (id, company_id, integration_client_id, type, version, payload, dedupe_key)
  SELECT gen_random_uuid(), p_company_id, c.id, 'catalog.updated', 1,
         jsonb_build_object('productId', p_product_id, 'slug', v_slug),
         'catalog:' || p_product_id
    FROM integration_clients c
   WHERE c.company_id = p_company_id
     AND c.revoked_at IS NULL
     AND c.webhook_url IS NOT NULL
     AND 'catalog:read' = ANY (c.scopes)
  ON CONFLICT ("integration_client_id", "dedupe_key")
    WHERE "status" = 'pending' AND "dedupe_key" IS NOT NULL
  DO NOTHING;
END;
$$;

-- Disponibilidade no site muda quando o saldo livre cruza o zero (ADR-0022,
-- item 4). Cobre todas as rotas de estoque, inclusive a limpeza de reservas
-- vencidas, e os kits montados na hora que usam a variação como peça.
CREATE FUNCTION stock_balance_catalog_event() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  v_old NUMERIC := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE OLD.quantity_available END;
  v_product UUID;
BEGIN
  IF (v_old > 0) = (NEW.quantity_available > 0) THEN
    RETURN NEW;
  END IF;
  FOR v_product IN
    SELECT product_id FROM product_variants
     WHERE id = NEW.product_variant_id AND company_id = NEW.company_id
    UNION
    SELECT kit_product_id FROM product_kit_components
     WHERE component_variant_id = NEW.product_variant_id
       AND company_id = NEW.company_id
       AND deleted_at IS NULL
  LOOP
    PERFORM enqueue_catalog_updated(NEW.company_id, v_product);
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER stock_balances_catalog_event
  AFTER INSERT OR UPDATE OF quantity_available ON stock_balances
  FOR EACH ROW EXECUTE FUNCTION stock_balance_catalog_event();
