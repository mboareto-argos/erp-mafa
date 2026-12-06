-- Fase 1, N1: o banco também barra saldo inválido, além da baixa condicional
-- feita pela aplicação (InventoryService.decrementAvailable).

-- Reservado e em trânsito nunca ficam negativos. NOT VALID: vale para toda
-- escrita nova sem reprovar linhas antigas (conferidas na homologação antes).
ALTER TABLE "stock_balances"
  ADD CONSTRAINT "stock_balances_quantity_reserved_non_negative"
  CHECK ("quantity_reserved" >= 0) NOT VALID;
ALTER TABLE "stock_balances"
  ADD CONSTRAINT "stock_balances_quantity_in_transit_non_negative"
  CHECK ("quantity_in_transit" >= 0) NOT VALID;

-- Disponível negativo só quando a empresa permite (companies.allow_negative_stock).
-- Só barra quando o saldo DIMINUI para negativo: uma entrada que melhora um
-- saldo que já estava negativo continua permitida.
CREATE OR REPLACE FUNCTION "stock_balances_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."quantity_available" < 0
     AND (TG_OP = 'INSERT' OR NEW."quantity_available" < OLD."quantity_available")
     AND NOT EXISTS (
       SELECT 1 FROM "companies" c
       WHERE c."id" = NEW."company_id" AND c."allow_negative_stock"
     ) THEN
    RAISE EXCEPTION 'Saldo disponível negativo não permitido para a empresa %', NEW."company_id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "stock_balances_guard"
  BEFORE INSERT OR UPDATE ON "stock_balances"
  FOR EACH ROW EXECUTE FUNCTION "stock_balances_guard"();
