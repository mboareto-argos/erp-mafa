-- Fase 3, PR-G (ADR-0005, itens 3 e 4; ADR-0022, itens 5 e 8; D19): item por
-- encomenda do pedido online ligado ao item da compra que vai trazê-lo.
-- Só adições.
ALTER TABLE "sale_items" ADD COLUMN "purchase_item_id" UUID;

CREATE INDEX "sale_items_company_id_purchase_item_id_idx" ON "sale_items"("company_id", "purchase_item_id");

ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_purchase_item_id_fkey" FOREIGN KEY ("purchase_item_id") REFERENCES "purchase_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
