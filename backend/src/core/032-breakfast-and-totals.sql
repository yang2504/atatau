CREATE TABLE reservation_breakfast_days (
  reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  day TEXT NOT NULL,
  PRIMARY KEY(reservation_id, day)
);

-- Distinguish the distribution of an agreed total from manually priced nights.
ALTER TABLE reservation_night_rates ADD COLUMN from_total INTEGER NOT NULL DEFAULT 0 CHECK (from_total IN (0,1));
