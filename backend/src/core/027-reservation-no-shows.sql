CREATE TABLE reservations_new (
  id INTEGER PRIMARY KEY, guest_name TEXT NOT NULL, pax INTEGER NOT NULL CHECK(pax > 0),
  check_in TEXT NOT NULL, check_out TEXT NOT NULL CHECK(check_out > check_in),
  platform_id INTEGER NOT NULL REFERENCES platforms(id),
  status TEXT NOT NULL CHECK(status IN ('pending','confirmed','in_house','checked_out','cancelled','no_show')) DEFAULT 'confirmed',
  folio_mode TEXT NOT NULL CHECK(folio_mode IN ('shared','individual')),
  comments TEXT NOT NULL DEFAULT '', created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  nightly_cents INTEGER CHECK(nightly_cents BETWEEN 0 AND 100000000),
  arrival_time TEXT NOT NULL DEFAULT '',
  breakfast INTEGER NOT NULL DEFAULT 0 CHECK(breakfast IN (0,1)),
  checked_in_by INTEGER REFERENCES users(id),
  checked_in_at TEXT,
  folio_holder TEXT NOT NULL DEFAULT '',
  no_show_at TEXT
);
INSERT INTO reservations_new (id,guest_name,pax,check_in,check_out,platform_id,status,folio_mode,comments,
  created_by,created_at,nightly_cents,arrival_time,breakfast,checked_in_by,checked_in_at,folio_holder)
SELECT id,guest_name,pax,check_in,check_out,platform_id,status,folio_mode,comments,
  created_by,created_at,nightly_cents,arrival_time,breakfast,checked_in_by,checked_in_at,folio_holder FROM reservations;
DROP TABLE reservations;
ALTER TABLE reservations_new RENAME TO reservations;
CREATE INDEX reservations_pending_arrival ON reservations(check_in)
  WHERE status IN ('pending','confirmed') AND checked_in_at IS NULL AND checked_in_by IS NULL;
