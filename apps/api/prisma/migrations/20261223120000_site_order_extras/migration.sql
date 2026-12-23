-- Fase 5, PR-B (D19, D41, D44; ADR-0025, item 20): complementos do pedido
-- online para o site. Só acrescenta.

-- Origem do aceite de ofertas dado no checkout do site.
ALTER TYPE "MarketingConsentSource" ADD VALUE 'site';

ALTER TABLE "online_orders"
  -- Presente: caixa sem preço e cartão com mensagem, sem custo (D41).
  ADD COLUMN "is_gift" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "gift_message" TEXT,
  -- Prazo prometido na criação, em dias úteis após o pagamento. Nulo nos
  -- pedidos anteriores a esta migration.
  ADD COLUMN "delivery_min_days" INTEGER,
  ADD COLUMN "delivery_max_days" INTEGER,
  ADD CONSTRAINT "online_orders_gift_message_check"
    CHECK ("gift_message" IS NULL
      OR ("is_gift" AND char_length("gift_message") BETWEEN 1 AND 200)),
  ADD CONSTRAINT "online_orders_delivery_days_check"
    CHECK (("delivery_min_days" IS NULL) = ("delivery_max_days" IS NULL)
      AND ("delivery_min_days" IS NULL
        OR ("delivery_min_days" > 0 AND "delivery_max_days" >= "delivery_min_days")));
