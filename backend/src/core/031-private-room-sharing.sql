CREATE TABLE reservation_private_shares (
  reservation_id INTEGER PRIMARY KEY REFERENCES reservations(id),
  owner_id INTEGER NOT NULL REFERENCES reservations(id),
  unit_id INTEGER NOT NULL REFERENCES units(id),
  day TEXT NOT NULL,
  CHECK(reservation_id<>owner_id)
);
CREATE INDEX reservation_private_share_owner ON reservation_private_shares(owner_id,unit_id);
DROP VIEW reservation_shared_room_owner;

CREATE VIEW reservation_shared_room_owner AS
WITH RECURSIVE sharing(child_id,source_id,unit_id,starts_on) AS (
  SELECT child_id,source_id,shared_unit_id,day FROM reservation_splits WHERE shared_unit_id IS NOT NULL
  UNION ALL
  SELECT reservation_id,owner_id,unit_id,day FROM reservation_private_shares
), lineage(child_id,source_id,unit_id,starts_on) AS (
  SELECT child_id,source_id,unit_id,starts_on FROM sharing
  UNION ALL
  SELECT l.child_id,p.source_id,l.unit_id,l.starts_on
  FROM lineage l JOIN sharing p ON p.child_id=l.source_id AND p.unit_id=l.unit_id
)
SELECT l.child_id,l.source_id AS owner_id,l.unit_id,l.starts_on FROM lineage l
WHERE NOT EXISTS (SELECT 1 FROM sharing p WHERE p.child_id=l.source_id AND p.unit_id=l.unit_id);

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
  WHERE NOT EXISTS (SELECT 1 FROM reservation_private_shares sh
    WHERE sh.reservation_id=m.reservation_id AND sh.day=m.day AND sh.unit_id=m.unit_id)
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
