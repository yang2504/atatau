ALTER TABLE foreign_receipts ADD COLUMN agreed_cents INTEGER CHECK(agreed_cents>0);
ALTER TABLE folio_payments ADD COLUMN charge_adjustment_cents INTEGER NOT NULL DEFAULT 0
  CHECK(charge_adjustment_cents BETWEEN -99 AND 99);
