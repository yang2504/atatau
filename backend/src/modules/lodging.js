export const MAX_NIGHTLY_CENTS = 100_000_000;

export function lodgingShare(nightlyCents, pax, position) {
  return position === null
    ? nightlyCents
    : Math.floor(nightlyCents / pax) + Number(position < nightlyCents % pax);
}

export function nightRates(db, reservationId) {
  const rows = db.prepare("SELECT day,nightly_cents FROM reservation_night_rates WHERE reservation_id=?")
    .all(reservationId);
  return Object.fromEntries(rows.map((row) => [row.day, row.nightly_cents]));
}

export function* nightDates(start, end) {
  for (let time = Date.parse(start); time < Date.parse(end); time += 86400000)
    yield new Date(time).toISOString().slice(0, 10);
}

export function paidNights(db, reservationId, nightlyCents, overrides) {
  const extras = db.prepare("SELECT joined_on,nightly_cents FROM guests WHERE reservation_id=? AND joined_on IS NOT NULL").all(reservationId);
  return db
    .prepare(
      `SELECT day,SUM(amount) AS total FROM (
        SELECT p.lodging_day AS day,p.retained_cents-p.charge_adjustment_cents AS amount FROM folio_payment_balances p
        JOIN folios f ON f.id=p.folio_id WHERE f.reservation_id=:reservation AND p.lodging_day IS NOT NULL AND p.voided=0
        UNION ALL
        SELECT c.day,c.amount_cents FROM folio_split_credit_net c JOIN folios f ON f.id=c.folio_id WHERE f.reservation_id=:reservation
      ) GROUP BY day`,
    )
    .all({ reservation: reservationId })
    .filter((row) => row.total === ((overrides[row.day] ?? nightlyCents) ?? 0) +
      extras.reduce((sum, guest) => sum + (guest.joined_on <= row.day ? guest.nightly_cents : 0), 0))
    .map((row) => row.day);
}
