-- Fase 5, PR-C (ADR-0025, item 27): inbox dos avisos do ERP.
CREATE TABLE "webhook_inbox" (
    "event_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "webhook_inbox_pkey" PRIMARY KEY ("event_id")
);

CREATE INDEX "webhook_inbox_completed_at_idx" ON "webhook_inbox"("completed_at");
