CREATE TABLE reservation_departures (
  id INTEGER PRIMARY KEY,
  reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  scheduled_at TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  recorded_by INTEGER REFERENCES users(id),
  turn_id INTEGER REFERENCES cash_turns(id),
  reversed_at TEXT,
  reversed_by INTEGER REFERENCES users(id)
);
CREATE UNIQUE INDEX reservation_departures_active ON reservation_departures(reservation_id) WHERE reversed_at IS NULL;
CREATE INDEX reservation_departures_turn ON reservation_departures(turn_id) WHERE reversed_at IS NULL;
