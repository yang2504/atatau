CREATE TABLE cash_entries_new (
  id INTEGER PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
  detail TEXT NOT NULL, base_cents INTEGER NOT NULL CHECK(base_cents > 0),
  surcharge_cents INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id), voided INTEGER NOT NULL DEFAULT 0,
  cash_box TEXT NOT NULL DEFAULT 'petty' CHECK(cash_box IN ('petty','pub','reserve')),
  turn_id INTEGER REFERENCES cash_turns(id),
  CHECK(cash_box <> 'reserve' OR (method='Efectivo' AND turn_id IS NULL))
);
INSERT INTO cash_entries_new(id,day,kind,detail,base_cents,surcharge_cents,method,user_id,voided,cash_box,turn_id)
SELECT id,day,kind,detail,base_cents,surcharge_cents,method,user_id,voided,cash_box,turn_id FROM cash_entries;
DROP TABLE cash_entries;
ALTER TABLE cash_entries_new RENAME TO cash_entries;
CREATE INDEX cash_entries_day ON cash_entries(day);
CREATE INDEX cash_entries_box_day ON cash_entries(cash_box,day);
CREATE INDEX cash_entries_turn ON cash_entries(turn_id);
