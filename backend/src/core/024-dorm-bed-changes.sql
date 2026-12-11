CREATE TABLE reservation_bed_changes (
  reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  slot TEXT NOT NULL,
  day TEXT NOT NULL,
  unit_id INTEGER NOT NULL REFERENCES units(id),
  PRIMARY KEY (reservation_id,slot,day)
);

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
), assignments AS (
  SELECT s.*,s.original_unit_id AS unit_id,s.starts_on AS day FROM slots s
  WHERE NOT EXISTS (SELECT 1 FROM reservation_bed_changes c
    WHERE c.reservation_id=s.reservation_id AND c.slot=s.slot AND c.day=s.starts_on)
  UNION ALL
  SELECT s.*,c.unit_id,c.day FROM slots s JOIN reservation_bed_changes c USING(reservation_id,slot)
  WHERE c.day>=s.starts_on AND c.day<s.ends_on
)
SELECT reservation_id,unit_id,day AS starts_on,
  COALESCE(LEAD(day) OVER (PARTITION BY reservation_id,slot ORDER BY day),ends_on) AS ends_on,
  guest_id IS NOT NULL AS extra,slot,original_unit_id,guest_id
FROM assignments;
