-- Fase 3, PR-D (ADR-0022, itens 2 a 4; D12, D13, D14): canal site na venda,
-- reserva com validade e disponibilidade por estado. Só adições.
ALTER TYPE "SalesChannel" ADD VALUE 'site';
ALTER TYPE "StockReservationStatus" ADD VALUE 'expired';

ALTER TABLE "stock_reservations" ADD COLUMN "expires_at" TIMESTAMP(3);

ALTER TABLE "companies"
  ADD COLUMN "site_reservation_minutes" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN "site_max_per_order" INTEGER NOT NULL DEFAULT 3,
  ADD CONSTRAINT "companies_site_reservation_minutes_check"
    CHECK ("site_reservation_minutes" BETWEEN 5 AND 1440),
  ADD CONSTRAINT "companies_site_max_per_order_check"
    CHECK ("site_max_per_order" BETWEEN 1 AND 99);

ALTER TABLE "product_variants"
  ADD COLUMN "accepts_backorder" BOOLEAN NOT NULL DEFAULT false;
