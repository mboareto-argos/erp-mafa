-- Fase 3, PR-H (ADR-0023): promoção agendada muda o preço sem nenhuma
-- gravação, então o job avisa o início e o fim (catalog.updated) uma vez
-- cada. Só olha as últimas 24 horas, e as promoções antigas não precisam de
-- carga inicial.
ALTER TABLE "product_promotions"
  ADD COLUMN "start_notified_at" TIMESTAMP(3),
  ADD COLUMN "end_notified_at" TIMESTAMP(3);
