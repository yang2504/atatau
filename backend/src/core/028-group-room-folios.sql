ALTER TABLE reservations ADD COLUMN group_folio_by_room INTEGER NOT NULL DEFAULT 0
  CHECK(group_folio_by_room IN (0,1) AND (group_folio_by_room=0 OR folio_mode='shared'));

ALTER TABLE folios ADD COLUMN assigned_room_id INTEGER REFERENCES rooms(id);
ALTER TABLE folios ADD COLUMN room_nightly_cents INTEGER
  CHECK((assigned_room_id IS NULL AND room_nightly_cents IS NULL)
    OR (assigned_room_id IS NOT NULL AND guest_id IS NULL AND room_nightly_cents IS NOT NULL
      AND room_nightly_cents BETWEEN 0 AND 100000000));

DROP INDEX shared_folio;
CREATE UNIQUE INDEX shared_folio ON folios(reservation_id) WHERE guest_id IS NULL AND assigned_room_id IS NULL;
CREATE UNIQUE INDEX folio_per_room ON folios(reservation_id,assigned_room_id) WHERE assigned_room_id IS NOT NULL;
