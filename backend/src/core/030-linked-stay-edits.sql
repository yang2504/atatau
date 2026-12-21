CREATE TABLE reservation_splits_new (
  child_id INTEGER PRIMARY KEY REFERENCES reservations(id),
  source_id INTEGER NOT NULL REFERENCES reservations(id),
  day TEXT NOT NULL,
  shared_unit_id INTEGER REFERENCES units(id),
  CHECK(source_id<>child_id)
);
INSERT INTO reservation_splits_new SELECT * FROM reservation_splits;
DROP TABLE reservation_splits;
ALTER TABLE reservation_splits_new RENAME TO reservation_splits;
CREATE INDEX reservation_split_source ON reservation_splits(source_id,day);

DROP VIEW folio_split_credit_net;
CREATE TABLE folio_split_credits_new (
  source_payment_id INTEGER NOT NULL REFERENCES folio_payments(id),
  source_folio_id INTEGER NOT NULL REFERENCES folios(id),
  source_day TEXT NOT NULL,
  target_folio_id INTEGER NOT NULL REFERENCES folios(id),
  target_day TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
  PRIMARY KEY(source_payment_id,source_folio_id,source_day,target_folio_id,target_day),
  CHECK(source_folio_id<>target_folio_id)
);
INSERT INTO folio_split_credits_new
SELECT c.source_payment_id,p.folio_id,p.lodging_day,c.target_folio_id,c.target_day,c.amount_cents
FROM folio_split_credits c JOIN folio_payments p ON p.id=c.source_payment_id;
DROP TABLE folio_split_credits;
ALTER TABLE folio_split_credits_new RENAME TO folio_split_credits;
CREATE INDEX folio_split_credit_target ON folio_split_credits(target_folio_id,target_day);
CREATE INDEX folio_split_credit_source ON folio_split_credits(source_folio_id,source_day);

CREATE VIEW folio_split_credit_net AS
SELECT folio_id,day,SUM(amount) AS amount_cents FROM (
  SELECT target_folio_id AS folio_id,target_day AS day,amount_cents AS amount FROM folio_split_credits
  UNION ALL
  SELECT source_folio_id,source_day,-amount_cents FROM folio_split_credits
) GROUP BY folio_id,day;

CREATE VIEW reservation_shared_room_owner AS
WITH RECURSIVE lineage(child_id,source_id,unit_id) AS (
  SELECT child_id,source_id,shared_unit_id FROM reservation_splits WHERE shared_unit_id IS NOT NULL
  UNION ALL
  SELECT l.child_id,p.source_id,l.unit_id
  FROM lineage l JOIN reservation_splits p ON p.child_id=l.source_id AND p.shared_unit_id=l.unit_id
)
SELECT l.child_id,l.source_id AS owner_id,l.unit_id FROM lineage l
WHERE NOT EXISTS (SELECT 1 FROM reservation_splits p WHERE p.child_id=l.source_id AND p.shared_unit_id=l.unit_id);

DROP VIEW reservation_occupancy;
CREATE VIEW reservation_occupancy AS
WITH move_dates AS (
  SELECT reservation_id,day,LEAD(day) OVER (PARTITION BY reservation_id ORDER BY day) AS next_day
  FROM (SELECT DISTINCT reservation_id,day FROM reservation_moves)
), slots(reservation_id,slot,original_unit_id,starts_on,ends_on,guest_id) AS (
  SELECT r.id,'a:'||a.unit_id,a.unit_id,r.check_in,
    COALESCE((SELECT MIN(m.day) FROM reservation_moves m WHERE m.reservation_id=r.id),r.check_out),NULL
  FROM allocations a JOIN reservations r ON r.id=a.reservation_id
  UNION ALL
  SELECT r.id,'m:'||m.day||':'||m.unit_id,m.unit_id,m.day,COALESCE(d.next_day,r.check_out),NULL
  FROM reservation_moves m JOIN move_dates d USING(reservation_id,day) JOIN reservations r ON r.id=m.reservation_id
  UNION ALL
  SELECT r.id,'g:'||g.id,g.unit_id,g.joined_on,r.check_out,g.id
  FROM guests g JOIN reservations r ON r.id=g.reservation_id WHERE g.joined_on IS NOT NULL
), dated AS (
  SELECT s.*,
    MIN(MAX(s.ends_on,COALESCE((SELECT MAX(child.check_out) FROM reservation_shared_room_owner sh
      JOIN reservations child ON child.id=sh.child_id
      WHERE sh.owner_id=s.reservation_id AND sh.unit_id=s.original_unit_id
        AND s.ends_on=(SELECT check_out FROM reservations WHERE id=s.reservation_id)
        AND child.status NOT IN ('cancelled','no_show')),s.ends_on)),
      COALESCE((SELECT MIN(sp.day) FROM reservation_splits sp
      JOIN reservation_split_guests g ON g.child_id=sp.child_id
      WHERE sp.source_id=s.reservation_id AND g.released_slot=s.slot),'9999-12-31')) AS split_end
  FROM slots s
), assignments AS (
  SELECT s.*,s.original_unit_id AS unit_id,s.starts_on AS day FROM dated s
  WHERE s.starts_on<s.split_end AND NOT EXISTS (SELECT 1 FROM reservation_bed_changes c
    WHERE c.reservation_id=s.reservation_id AND c.slot=s.slot AND c.day=s.starts_on)
  UNION ALL
  SELECT s.*,c.unit_id,c.day FROM dated s JOIN reservation_bed_changes c USING(reservation_id,slot)
  WHERE c.day>=s.starts_on AND c.day<s.split_end
)
SELECT reservation_id,unit_id,day AS starts_on,
  COALESCE(LEAD(day) OVER (PARTITION BY reservation_id,slot ORDER BY day),split_end) AS ends_on,
  guest_id IS NOT NULL AS extra,slot,original_unit_id,guest_id
FROM assignments;
