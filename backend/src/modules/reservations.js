import { Router } from "express";
import { createHash } from "node:crypto";
import { transaction } from "../core/database.js";
import { MAX_NIGHTLY_CENTS, nightDates, nightRates, paidNights } from "./lodging.js";
import { localDay } from "../core/charges.js";
import { canSeeSuperadmin } from "./users.js";
import { scheduledTurnAt } from "./shifts.js";
import { applyLodgingSplit, createRoomFolios, ensureReservationFolios, lodgingForSplit, recordStayPayment, setNightlyRates, reservationFolioBalances } from "./folios.js";
import {
  text,
  integer,
  choice,
  date,
  fail,
  audit,
} from "../core/validation.js";

const addedGuests = (db, id) => db.prepare(`SELECT id,name,joined_on,unit_id,nightly_cents
  FROM guests WHERE reservation_id=? AND joined_on IS NOT NULL ORDER BY id`).all(id);

function staySplit(db, id) {
  return db.prepare(`SELECT 1 FROM reservation_splits WHERE source_id=:id OR child_id=:id
    UNION ALL SELECT 1 FROM reservation_private_shares WHERE owner_id=:id OR reservation_id=:id LIMIT 1`).get({ id });
}

function privateSharing(db, id) {
  return db.prepare("SELECT * FROM reservation_private_shares WHERE reservation_id=? OR owner_id=? ORDER BY day,reservation_id").all(id, id);
}

function paxInRoom(db, reservationId, unitId, day) {
  return db.prepare(`SELECT COALESCE((SELECT a.pax FROM allocations a WHERE a.reservation_id=r.id AND a.unit_id=:unit),r.pax)
    - (SELECT COUNT(*) FROM reservation_splits sp JOIN reservation_split_guests g ON g.child_id=sp.child_id
       WHERE sp.source_id=r.id AND sp.day<=:day)
    + (SELECT COUNT(*) FROM guests g WHERE g.reservation_id=r.id AND g.joined_on<=:day AND g.unit_id=:unit) AS pax
    FROM reservations r WHERE id=:id AND check_in<=:day AND check_out>:day AND status NOT IN ('cancelled','no_show')`)
    .get({ id: reservationId, unit: unitId, day })?.pax ?? 0;
}

export function privateVacancy(db, owner, unit, capacity, start, end) {
  const members = db.prepare(`SELECT child_id,starts_on FROM reservation_shared_room_owner
    WHERE owner_id=? AND unit_id=?`).all(owner, unit);
  let free = capacity;
  for (const day of nightDates(start, end)) {
    const used = paxInRoom(db, owner, unit, day) + members.reduce((sum, member) =>
      sum + (member.starts_on <= day ? paxInRoom(db, member.child_id, unit, day) : 0), 0);
    free = Math.min(free, capacity - used);
  }
  return free;
}

function availablePrivateShares(db, sourceId, start, end) {
  return db.prepare(`SELECT u.id AS unit_id,u.capacity,rm.id AS room_id,r.id AS owner_id,r.guest_name
    FROM reservation_occupancy o JOIN units u ON u.id=o.unit_id JOIN rooms rm ON rm.id=u.room_id
    JOIN reservations r ON r.id=o.reservation_id
    WHERE rm.type='private' AND rm.active=1 AND u.active=1 AND r.status='in_house' AND r.id<>:source
      AND o.starts_on<=:start AND o.ends_on>=:end AND r.check_out>=:end`)
    .all({ source: sourceId, start, end })
    .map((room) => ({ ...room, free_pax: privateVacancy(db, room.owner_id, room.unit_id, room.capacity, start, end) }))
    .filter((room) => room.free_pax > 0);
}

function validatePrivateShare(db, source, owner, unit, pax, day, end) {
  const destination = availablePrivateShares(db, source, day, end)
    .find((room) => room.unit_id === unit && room.owner_id === owner);
  if (!destination || destination.free_pax < pax)
    fail("La habitación compartida ya no tiene plazas suficientes para todas esas noches.", 409);
}

function occupiedUnit(db) {
  return db.prepare(`SELECT 1 FROM reservations r
    JOIN reservation_occupancy a ON a.reservation_id=r.id WHERE a.unit_id=:unit
    AND r.id<>:id AND r.status NOT IN ('cancelled','no_show') AND a.starts_on<a.ends_on AND a.starts_on<:end AND a.ends_on>:start
    LIMIT 1`);
}

const movesFor = (db, id) => db.prepare(
  "SELECT day,unit_id FROM reservation_moves WHERE reservation_id=? ORDER BY day,unit_id",
).all(id);

const occupancyFor = (db, id) => db.prepare(
  "SELECT unit_id,starts_on,ends_on,slot,original_unit_id,guest_id FROM reservation_occupancy WHERE reservation_id=? AND starts_on<ends_on ORDER BY starts_on,unit_id",
).all(id);

const checkoutTime = "12:00:00";

function recordDeparture(db, reservation, user, now = new Date()) {
  const scheduled = new Date(`${reservation.check_out}T${checkoutTime}-04:00`).toISOString();
  db.prepare(`INSERT INTO reservation_departures(reservation_id,scheduled_at,recorded_at,recorded_by,turn_id)
    VALUES(?,?,?,?,?)`).run(reservation.id, scheduled, now.toISOString(), user?.id ?? null,
      scheduledTurnAt(db, scheduled, user?.id));
}

export function closeExpiredStays(db, now = new Date()) {
  const overdue = db.prepare("SELECT id,check_out FROM reservations WHERE status='in_house' AND check_out<?");
  const day = localDay(now);
  if (!overdue.get(day)) return;
  transaction(db, () => {
    const close = db.prepare("UPDATE reservations SET status='checked_out' WHERE id=?");
    for (const reservation of overdue.all(day)) {
      close.run(reservation.id);
      recordDeparture(db, reservation, null, now);
    }
  });
}

export function markNoShows(db, now = new Date()) {
  return db.prepare(`UPDATE reservations SET status='no_show',no_show_at=?
    WHERE status IN ('pending','confirmed') AND checked_in_at IS NULL AND checked_in_by IS NULL AND check_in<?`)
    .run(now.toISOString(), localDay(now)).changes;
}

function reverseNoShow(db, id, body, user) {
  if (!canSeeSuperadmin(user)) fail("Solo el superadministrador puede revertir un No show.", 403);
  return transaction(db, () => {
    const previous = db.prepare("SELECT * FROM reservations WHERE id=?").get(id);
    if (!previous) fail("Reserva inexistente.", 404);
    if (previous.status !== "no_show" || previous.no_show_at !== body.expected_no_show_at)
      fail("El No show cambió. Vuelve a abrir la reserva.", 409);
    const now = new Date();
    const day = localDay(now);
    const status = previous.check_out < day ? "checked_out" : "in_house";
    const spans = occupancyFor(db, id);
    if (!spans.length) fail("La reserva no tiene plazas asignadas.", 409);
    const overlap = occupiedUnit(db);
    const active = db.prepare("SELECT 1 FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=? AND u.active=1 AND r.active=1");
    for (const span of spans) {
      if ((span.ends_on > day && !active.get(span.unit_id)) ||
          overlap.get({ unit: span.unit_id, id, start: span.starts_on, end: span.ends_on }))
        fail("Una habitación o cama de la reserva ya no está disponible en las fechas originales.", 409);
    }
    const rates = nightRates(db, id);
    const before = reservationSnapshot(db, previous, rates);
    const updated = db.prepare(`UPDATE reservations SET status=?,no_show_at=NULL,checked_in_by=?,checked_in_at=?
      WHERE id=? RETURNING *`).get(status, user.id, now.toISOString(), id);
    if (!previous.group_folio_by_room)
      ensureReservationFolios(db, id, previous.folio_mode, previous.folio_holder || `Grupo de ${previous.guest_name}`, user);
    if (status === "checked_out") recordDeparture(db, updated, user, now);
    audit(db, user, "reverse_no_show", "reservation", id, before, reservationSnapshot(db, updated, rates));
    return { id, status };
  });
}

function reverseDeparture(db, id, user) {
  db.prepare(`UPDATE reservation_departures SET reversed_at=?,reversed_by=? WHERE reservation_id=? AND reversed_at IS NULL`)
    .run(new Date().toISOString(), user.id, id);
}

function changeBeds(db, reservation, request, day) {
  if (reservation?.status !== "in_house" || request.day !== day || day < reservation.check_in || day >= reservation.check_out)
    fail("El cambio de cama requiere una noche vigente y la entrada registrada. Vuelve a abrir la reserva.", 409);
  const changes = request.changes;
  if (!Array.isArray(changes) || !changes.length || new Set(changes.map((c) => c?.slot)).size !== changes.length)
    fail("Revisa las camas que deseas cambiar.");
  const occupancy = occupancyFor(db, reservation.id);
  const find = db.prepare("SELECT u.room_id,u.active,r.type,r.active AS room_active FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?");
  const save = db.prepare(`INSERT INTO reservation_bed_changes(reservation_id,slot,day,unit_id) VALUES(?,?,?,?)
    ON CONFLICT(reservation_id,slot,day) DO UPDATE SET unit_id=excluded.unit_id`);
  for (const change of changes) {
    const from = occupancy.find((s) => s.slot === change?.slot && s.starts_on <= day && day < s.ends_on);
    if (!from || from.unit_id !== change.from) fail("La asignación de camas cambió. Vuelve a abrir la reserva.", 409);
    const to = find.get(integer(change.to, "Cama"));
    if (!to?.active || !to.room_active || to.type !== "dorm" || to.room_id !== find.get(from.unit_id).room_id)
      fail("Selecciona una cama habilitada del mismo dormitorio.");
    save.run(reservation.id, from.slot, day, change.to);
  }
  if (db.prepare(`SELECT 1 FROM reservation_occupancy a JOIN reservation_occupancy b
    ON b.reservation_id=a.reservation_id AND b.unit_id=a.unit_id AND b.slot<>a.slot
    JOIN units u ON u.id=a.unit_id JOIN rooms r ON r.id=u.room_id AND r.type='dorm'
    WHERE a.reservation_id=? AND a.starts_on<a.ends_on AND b.starts_on<b.ends_on
      AND a.starts_on<b.ends_on AND b.starts_on<a.ends_on LIMIT 1`).get(reservation.id))
    fail("Una cama está asignada a otro huésped de la reserva.", 409);
}

function validateExtraRates(extras, start, end, base, rates) {
  for (const day of nightDates(start, end)) {
    const total = extras.reduce((sum, guest) => sum + (guest.joined_on <= day ? guest.nightly_cents : 0), rates[day] ?? base ?? 0);
    if (total > MAX_NIGHTLY_CENTS) fail("El total por noche supera el importe permitido.");
  }
}

// La unidad física queda bloqueada por la anfitriona hasta la última salida.
// Para mostrar personas y cuentas cada reserva aporta solo sus propias noches.
function privateStays(reservation, privateRooms, shared) {
  const { id, occupancy, check_out, room_assignments, partial_stays, added_guests } = reservation;
  const spans = occupancy.filter((s) => !s.guest_id && privateRooms.has(s.unit_id));
  if (shared) spans.push({ ...shared, ends_on: check_out });
  return spans.flatMap(({ unit_id, starts_on, ends_on }) => {
    const room_id = privateRooms.get(unit_id);
    const end = ends_on < check_out ? ends_on : check_out;
    const base = room_assignments.find((a) => a.room_id === room_id)?.pax ?? reservation.pax;
    const changes = new Map();
    for (const guest of added_guests.filter((g) => g.unit_id === unit_id))
      changes.set(guest.joined_on, (changes.get(guest.joined_on) ?? 0) + 1);
    for (const split of partial_stays.filter((s) => s.source_id === id))
      changes.set(split.day, (changes.get(split.day) ?? 0) - split.guest_ids.length);
    const stays = [];
    let start = starts_on, pax = base;
    const append = (until) => {
      if (start < until) stays.push({ room_id, unit_id, starts_on: start, ends_on: until, pax,
        shared: shared?.unit_id === unit_id && shared.starts_on <= start });
    };
    for (const day of [...changes.keys()].sort()) {
      if (day >= end) break;
      append(day);
      if (day > start) start = day;
      pax += changes.get(day);
    }
    append(end);
    return stays;
  });
}

export function listReservations(db, full = 1) {
  const privateRooms = new Map(db.prepare(`SELECT u.id,u.room_id FROM units u JOIN rooms r ON r.id=u.room_id
    WHERE r.type='private'`).all().map((u) => [u.id, u.room_id]));
  const shared = new Map(db.prepare("SELECT child_id,unit_id,starts_on FROM reservation_shared_room_owner")
    .all().map((row) => [row.child_id, row]));
  return db
    .prepare(
      `SELECT r.*,p.name AS platform_name,
        COALESCE(creation.actor_name,creator.name) AS created_by_name,
        COALESCE(arrival.actor_name,u.name) AS checked_in_by_name,
        CASE WHEN recorded.id IS NOT NULL AND recorded.recorded_by IS NULL THEN 'Automática'
          ELSE COALESCE(departure.actor_name,closer.name) END AS checked_out_by_name,
        recorded.id AS departure_id, COALESCE(recorded.recorded_at,departure.created_at) AS checked_out_at,
        recorded.scheduled_at AS checkout_scheduled_at, recorded.turn_id AS checkout_turn_id,
        CASE WHEN shift_user.role='superadmin' AND NOT ? THEN 'Atatau' ELSE checkout_turn.user_name END AS checkout_turn_name,
        checkout_turn.started_at AS checkout_turn_start, checkout_turn.expires_at AS checkout_turn_end,
        creator.role AS creator_role,u.role AS check_in_role,closer.role AS check_out_role,
        (SELECT COALESCE(SUM(p.retained_cents),0) FROM folio_payment_balances p
          JOIN folios f ON f.id=p.folio_id WHERE f.reservation_id=r.id
          AND p.lodging_day IS NOT NULL AND p.voided=0) +
        (SELECT COALESCE(SUM(c.amount_cents),0) FROM folio_split_credit_net c JOIN folios f ON f.id=c.folio_id
          WHERE f.reservation_id=r.id) AS lodging_paid_cents,
        (SELECT COALESCE(SUM(p.charge_adjustment_cents),0) FROM folio_payments p
          JOIN folios f ON f.id=p.folio_id WHERE f.reservation_id=r.id
          AND p.lodging_day IS NOT NULL AND p.voided=0) AS lodging_adjustment_cents,
        EXISTS(SELECT 1 FROM reservation_night_rates nr WHERE nr.reservation_id=r.id AND nr.from_total=0) AS has_custom_rates,
        (SELECT json_group_array(b.day ORDER BY b.day) FROM reservation_breakfast_days b WHERE b.reservation_id=r.id) AS breakfast_days,
        EXISTS(SELECT 1 FROM folio_payment_balances cp JOIN folios cf ON cf.id=cp.folio_id
          WHERE cf.reservation_id=r.id AND cp.method='A/C CAMILO' AND cp.voided=0 AND cp.retained_cents>0) AS camilo
        FROM reservations r JOIN platforms p ON p.id=r.platform_id
        JOIN users creator ON creator.id=r.created_by
        LEFT JOIN audit_log creation ON creation.id=(
          SELECT id FROM audit_log WHERE entity='reservation' AND entity_id=r.id AND action='create' ORDER BY id LIMIT 1)
        LEFT JOIN users u ON u.id=r.checked_in_by
        LEFT JOIN audit_log arrival ON arrival.id=(
          SELECT id FROM audit_log WHERE entity='reservation' AND entity_id=r.id
            AND action='check_in' AND user_id=r.checked_in_by ORDER BY id LIMIT 1)
        LEFT JOIN audit_log departure ON r.status='checked_out' AND departure.id=(
          SELECT id FROM audit_log WHERE entity='reservation' AND entity_id=r.id AND action='check_out' ORDER BY id DESC LIMIT 1)
        LEFT JOIN users closer ON closer.id=departure.user_id
        LEFT JOIN reservation_departures recorded ON r.status='checked_out' AND recorded.reservation_id=r.id AND recorded.reversed_at IS NULL
        LEFT JOIN cash_turns checkout_turn ON checkout_turn.id=recorded.turn_id
        LEFT JOIN users shift_user ON shift_user.id=checkout_turn.user_id
        ORDER BY r.check_in,r.id`,
    )
    .all(full)
    .map(({ creator_role, check_in_role, check_out_role, ...r }) => {
      const rates = nightRates(db, r.id);
      const reservation = {
      ...r,
      created_by: !full && creator_role === "superadmin" ? null : r.created_by,
      created_by_name: !full && creator_role === "superadmin" ? "Atatau" : r.created_by_name,
      checked_in_by: !full && check_in_role === "superadmin" ? null : r.checked_in_by,
      checked_in_by_name: !full && check_in_role === "superadmin" ? "Atatau" : r.checked_in_by_name,
      checked_in_at: !full && check_in_role === "superadmin" ? null : r.checked_in_at,
      checked_out_by_name: !full && check_out_role === "superadmin" ? "Atatau" : r.checked_out_by_name,
      breakfast_days: JSON.parse(r.breakfast_days),
      has_custom_rates: Boolean(r.has_custom_rates),
      night_rates: rates,
      paid_nights: paidNights(db, r.id, r.nightly_cents, rates),
      ...reservationFolioBalances(db, r.id),
      partial_stays: partialStayDetails(db, r.id),
      private_shares: privateSharing(db, r.id),
      room_assignments: roomAssignments(db, r.id),
      added_guests: addedGuests(db, r.id),
      moves: movesFor(db, r.id),
      occupancy: occupancyFor(db, r.id),
      unit_ids: db
        .prepare("SELECT unit_id FROM allocations WHERE reservation_id=?")
        .all(r.id)
        .map((a) => a.unit_id),
      guests: db
        .prepare(
          "SELECT id,name FROM guests WHERE reservation_id=? AND joined_on IS NULL ORDER BY id",
        )
        .all(r.id),
      };
      return { ...reservation, private_stays: privateStays(reservation, privateRooms, shared.get(r.id)) };
    });
}

function partialStayDetails(db, id) {
  const people = db.prepare("SELECT guest_id FROM reservation_split_guests WHERE child_id=? ORDER BY guest_id");
  return db.prepare("SELECT * FROM reservation_splits WHERE source_id=? OR child_id=? ORDER BY day,child_id").all(id, id)
    .map((split) => ({ ...split, guest_ids: people.all(split.child_id).map(({ guest_id }) => guest_id) }));
}

function roomAssignments(db, id) {
  return db.prepare(`SELECT u.room_id, SUM(a.pax) AS pax, json_group_array(u.id ORDER BY u.id) AS unit_ids
    FROM allocations a JOIN units u ON u.id=a.unit_id
    WHERE a.reservation_id=? AND a.pax IS NOT NULL GROUP BY u.room_id ORDER BY u.room_id`)
    .all(id).map((row) => ({ ...row, unit_ids: JSON.parse(row.unit_ids) }));
}

function breakfastDays(db, id) {
  return db.prepare("SELECT day FROM reservation_breakfast_days WHERE reservation_id=? ORDER BY day")
    .all(id).map(({ day }) => day);
}

// The all-mornings flag follows extensions. Explicit dates follow moves of the same duration.
function saveBreakfastDays(db, id, before, start, end, all, selected) {
  const prior = before?.breakfast_days ?? [];
  if (selected === undefined) {
    const shift = before && Date.parse(end) - Date.parse(start) === Date.parse(before.check_out) - Date.parse(before.check_in)
      ? Date.parse(start) - Date.parse(before.check_in) : 0;
    selected = all ? [] : prior.map((day) => shift ? new Date(Date.parse(day) + shift).toISOString().slice(0, 10) : day)
      .filter((day) => start < day && day <= end);
  }
  if (!Array.isArray(selected) || selected.length > 366 || (all && selected.length) ||
      new Set(selected).size !== selected.length || selected.some((day) => date(day) <= start || day > end))
    fail("Elige mañanas sin repetir, desde el día siguiente a la entrada hasta la salida.");
  if (selected.length === prior.length && selected.every((day, index) => day === prior[index])) return;
  if (prior.length) db.prepare("DELETE FROM reservation_breakfast_days WHERE reservation_id=?").run(id);
  if (selected.length) {
    const add = db.prepare("INSERT INTO reservation_breakfast_days(reservation_id,day) VALUES(?,?)");
    for (const day of selected) add.run(id, day);
  }
}

function reservationSnapshot(db, reservation, rates) {
  const { created_by, checked_in_by, ...fields } = reservation;
  return {
    ...fields,
    breakfast_days: breakfastDays(db, fields.id),
    units: db.prepare(`SELECT a.unit_id,u.label,room.id AS room_id,room.name AS room_name,a.pax
      FROM allocations a JOIN units u ON u.id=a.unit_id JOIN rooms room ON room.id=u.room_id
      WHERE a.reservation_id=? ORDER BY a.unit_id`).all(fields.id).map(({ pax, ...unit }) =>
        pax === null ? unit : { ...unit, pax }),
    guests: db.prepare("SELECT id,name FROM guests WHERE reservation_id=? AND joined_on IS NULL ORDER BY id").all(fields.id),
    added_guests: addedGuests(db, fields.id),
    moves: movesFor(db, fields.id),
    bed_changes: db.prepare("SELECT slot,day,unit_id FROM reservation_bed_changes WHERE reservation_id=? ORDER BY day,slot").all(fields.id),
    folios: db.prepare("SELECT id,title,assigned_room_id,room_nightly_cents FROM folios WHERE reservation_id=? ORDER BY id").all(fields.id),
    night_rates: rates,
  };
}

function addGuest(db, id, body, user) {
  return transaction(db, () => {
    const reservation = db.prepare("SELECT * FROM reservations WHERE id=?").get(id);
    if (!reservation) fail("Reserva inexistente.", 404);
    if (staySplit(db, id)) fail("La estadía tiene una reserva vinculada. Conserva la configuración de ambas cuentas.", 409);
    if (movesFor(db, id).length) fail("La incorporación requiere una reserva sin traslados registrados.", 409);
    if (!["pending", "confirmed", "in_house"].includes(reservation.status) || reservation.check_out <= localDay())
      fail("Solo puedes ampliar los huéspedes de una reserva activa.", 409);
    const day = date(body.joined_on);
    if (day < reservation.check_in || day >= reservation.check_out)
      fail("La incorporación debe estar dentro de las noches de la reserva.");
    const name = text(body.name, "Nombre del huésped", 100);
    const rate = integer(body.nightly_cents, "Tarifa adicional por noche", 0, MAX_NIGHTLY_CENTS);
    const unitId = integer(body.unit_id, "Habitación o cama");
    const unit = db.prepare(`SELECT u.*,r.type,r.active AS room_active FROM units u JOIN rooms r ON r.id=u.room_id
      WHERE u.id=?`).get(unitId);
    if (!unit?.active || !unit.room_active) fail("La habitación o la cama no está habilitada.");
    const original = db.prepare(`SELECT a.unit_id,a.pax FROM allocations a JOIN units u ON u.id=a.unit_id
      WHERE a.reservation_id=? AND u.room_id=?`).all(id, unit.room_id);
    if (!original.length) fail("Selecciona un cuarto que ya pertenezca a esta reserva.");
    const extras = addedGuests(db, id);
    if (body.expected_added !== extras.length) fail("Los huéspedes cambiaron. Vuelve a abrir la reserva.", 409);
    if (body.expected_check_out !== reservation.check_out)
      fail("La fecha de salida cambió. Vuelve a abrir la reserva.", 409);
    const nightRatesByDay = nightRates(db, id);
    const before = reservationSnapshot(db, reservation, nightRatesByDay);
    if (unit.type === "private") {
      if ((original[0].pax ?? reservation.pax) + extras.filter((guest) => guest.unit_id === unitId).length >= unit.capacity)
        fail("La habitación no tiene plazas para otro huésped durante toda su estadía.", 409);
    } else if (occupancyFor(db, id).some((s) => s.unit_id === unitId && s.ends_on > day) ||
        occupiedUnit(db).get({ unit: unitId, id, end: reservation.check_out, start: day })) {
      fail("La cama está ocupada durante parte de la estadía. Elige otra cama.", 409);
    }
    validateExtraRates([...extras, { joined_on: day, nightly_cents: rate }], day, reservation.check_out, reservation.nightly_cents, nightRatesByDay);
    const result = db.prepare("INSERT INTO guests(reservation_id,name,joined_on,unit_id,nightly_cents) VALUES(?,?,?,?,?)")
      .run(id, name, day, unitId, rate);
    if (reservation.folio_mode === "individual" && (reservation.status !== "pending" ||
      db.prepare("SELECT 1 FROM folios WHERE reservation_id=?").get(id)))
      ensureReservationFolios(db, id, "individual", "", user);
    audit(db, user, "add_guest", "reservation", id, before, reservationSnapshot(db, reservation, nightRatesByDay));
    return { id: Number(result.lastInsertRowid) };
  });
}

function moveReservation(db, id, body, user) {
  return transaction(db, () => {
    const r = db.prepare("SELECT * FROM reservations WHERE id=?").get(id);
    if (!r) fail("Reserva inexistente.", 404);
    if (db.prepare("SELECT 1 FROM reservation_shared_room_owner WHERE child_id=? OR owner_id=?").get(id, id))
      fail("La habitación tiene una reserva compartida. Usa Separar huéspedes y cuenta para trasladar a parte del grupo.", 409);
    const reopening = r.status === "checked_out" && r.check_out === localDay();
    if ((!["pending", "confirmed", "in_house"].includes(r.status) && !reopening) ||
        roomAssignments(db, id).length || addedGuests(db, id).length)
      fail("El traslado se aplica a reservas activas de un solo cuarto, sin incorporaciones.", 409);
    const moves = movesFor(db, id);
    if (body.expected_check_out !== r.check_out || body.expected_last_move !== (moves.at(-1)?.day ?? null))
      fail("La reserva cambió. Vuelve a abrirla.", 409);
    const day = date(body.day);
    const end = date(body.check_out);
    if (day < r.check_in || (moves.length && day <= moves.at(-1).day) || day > r.check_out ||
        day < localDay() || end < r.check_out || end <= day || Date.parse(end) - Date.parse(r.check_in) > 366 * 86400000)
      fail("Elige una fecha de traslado válida y una salida posterior. Conserva las noches ya reservadas.");
    const splits = partialStayDetails(db, id).filter((split) => split.source_id === id);
    if (splits.some((split) => split.day > day)) fail("El traslado debe ser posterior a las separaciones programadas.", 409);
    const pax = r.pax - splits.reduce((count, split) => count + split.guest_ids.length, 0);
    const ids = body.unit_ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 30 || new Set(ids).size !== ids.length)
      fail("Selecciona las plazas del cuarto de destino.");
    const find = db.prepare(`SELECT u.*,r.type,r.active AS room_active FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?`);
    const units = ids.map((id) => find.get(integer(id, "Plaza")));
    if (units.some((unit) => !unit?.active || !unit.room_active))
      fail("Una de las plazas ya no está habilitada.");
    const first = units[0];
    if (units.some((unit) => unit.room_id !== first.room_id) ||
        (first.type === "private" ? units.length !== 1 || pax > first.capacity : units.length !== pax))
      fail("Elige un cuarto con capacidad suficiente o una cama por persona.");
    const previousUnits = occupancyFor(db, id).filter((span) => span.starts_on <= day && span.ends_on >= day &&
      span.ends_on === r.check_out);
    if (!previousUnits.length || find.get(previousUnits[0].unit_id).room_id === first.room_id)
      fail("Selecciona un cuarto distinto al actual.");
    const overlap = occupiedUnit(db);
    const share = body.share_with_reservation_id == null ? null : integer(body.share_with_reservation_id, "Reserva anfitriona");
    if (share) {
      if (r.status !== "in_house") fail("Registra la llegada antes de trasladar a una habitación compartida.", 409);
      validatePrivateShare(db, id, share, first.id, pax, day, end);
    }
    else if (units.some((unit) => overlap.get({ unit: unit.id, id, end, start: day })))
      fail("El cuarto o una cama de destino está ocupada en esas fechas.", 409);
    const rate = body.nightly_cents == null ? null : integer(body.nightly_cents, "Tarifa por noche", 0, MAX_NIGHTLY_CENTS);
    if (end > r.check_out && rate === null) fail("Indica la tarifa de las noches adicionales.");
    const rates = nightRates(db, id);
    const before = reservationSnapshot(db, r, rates);
    const insert = db.prepare("INSERT INTO reservation_moves(reservation_id,day,unit_id) VALUES(?,?,?)");
    for (const unit of units) insert.run(id, day, unit.id);
    if (share) db.prepare("INSERT INTO reservation_private_shares(reservation_id,owner_id,unit_id,day) VALUES(?,?,?,?)")
      .run(id, share, first.id, day);
    const status = reopening ? "in_house" : r.status;
    db.prepare("UPDATE reservations SET check_out=?,status=? WHERE id=?").run(end, status, id);
    if (reopening) reverseDeparture(db, id, user);
    if (rate !== null) setNightlyRates(db, { ...r, check_out: end }, day, end, rate);
    audit(db, user, "move_room", "reservation", id, before,
      reservationSnapshot(db, { ...r, status, check_out: end }, nightRates(db, id)));
    return { id };
  });
}

function updateLinkedStay(db, previous, body, user, extension, operational, reopening) {
  const id = previous.id;
  const rates = nightRates(db, id);
  const before = reservationSnapshot(db, previous, rates);
  const day = localDay();
  let status = previous.status;
  let end = previous.check_out;
  let extensionRate;
  if (reopening) {
    const departure = db.prepare("SELECT id FROM reservation_departures WHERE reservation_id=? AND reversed_at IS NULL").get(id);
    if (status !== "checked_out" || (departure?.id ?? null) !== body.expected_departure_id ||
        body.expected_check_out !== previous.check_out)
      fail("La salida cambió. Vuelve a abrir la reserva.", 409);
    if (!extension && end < day) fail("Alarga la estadía hasta una fecha futura para revertir la salida.", 409);
    status = "in_house";
  } else if (operational) {
    if (status !== "in_house" || body.status !== "checked_out" || body.stay_payment)
      fail("Usa la hoja correspondiente para cobrar la estadía.", 409);
    status = "checked_out";
  }
  if (!operational && (!reopening || extension)) {
    if (body.expected_check_out !== previous.check_out || body.expected_check_in !== previous.check_in)
      fail("Las fechas cambiaron. Vuelve a abrir la reserva.", 409);
    if (body.check_in !== previous.check_in) fail("La llegada original se conserva en una estadía dividida.", 409);
    end = date(body.check_out);
    if (end !== previous.check_out) {
      if (status !== "in_house" || end < day || end <= previous.check_in ||
          Date.parse(end) - Date.parse(previous.check_in) > 366 * 86400000)
        fail("Elige una salida vigente, posterior a la llegada y dentro de las 366 noches.");
      if (!extension && end > previous.check_out) fail("Usa Alargar estadía para indicar la tarifa de las noches nuevas.");
      if (end < previous.check_out) {
        if (db.prepare("SELECT 1 FROM reservation_splits WHERE source_id=? AND day>=?").get(id, end) ||
            db.prepare("SELECT 1 FROM reservation_private_shares WHERE (owner_id=? OR reservation_id=?) AND day>=?").get(id, id, end) ||
            db.prepare("SELECT 1 FROM reservation_bed_changes WHERE reservation_id=? AND day>=?").get(id, end) ||
            db.prepare("SELECT 1 FROM reservation_moves WHERE reservation_id=? AND day>=?").get(id, end))
          fail("La nueva salida quitaría una separación o cambio de plaza registrado.", 409);
        if (db.prepare(`SELECT 1 FROM folios f WHERE f.reservation_id=? AND (
          EXISTS (SELECT 1 FROM folio_payment_balances p WHERE p.folio_id=f.id AND p.lodging_day>=? AND p.voided=0
            AND (p.retained_cents>0 OR p.charge_adjustment_cents<>0))
          OR EXISTS (SELECT 1 FROM folio_split_credits c WHERE c.source_folio_id=f.id AND c.source_day>=?)
          OR EXISTS (SELECT 1 FROM folio_split_credits c WHERE c.target_folio_id=f.id AND c.target_day>=?))`).get(id, end, end, end))
          fail("La nueva salida quitaría noches con abonos o traspasos vinculados.", 409);
        db.prepare("DELETE FROM reservation_night_rates WHERE reservation_id=? AND day>=?").run(id, end);
      }
    }
    if (extension) {
      if (end <= previous.check_out || (reopening && end <= day)) fail("Indica una nueva salida posterior.");
      extensionRate = integer(body.extension_nightly_cents, "Tarifa de extensión", 0, MAX_NIGHTLY_CENTS);
    }
  }
  const editing = !operational && !extension && !reopening;
  const name = editing ? text(body.guest_name ?? previous.guest_name, "Titular", 100) : previous.guest_name;
  const comments = editing && typeof body.comments === "string" ? body.comments.trim() : previous.comments;
  if (comments.length > 2000) fail("Las observaciones admiten hasta 2000 caracteres.");
  const breakfast = editing ? integer(body.breakfast ?? previous.breakfast, "Desayuno", 0, 1) : previous.breakfast;
  const arrival = editing ? (body.arrival_time ?? previous.arrival_time) : previous.arrival_time;
  if (typeof arrival !== "string" || (arrival && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(arrival))) fail("Hora de llegada inválida.");
  const platform = editing ? integer(body.platform_id ?? previous.platform_id, "Plataforma") : previous.platform_id;
  if (platform !== previous.platform_id && !db.prepare("SELECT 1 FROM platforms WHERE id=? AND active=1").get(platform))
    fail("Selecciona una plataforma habilitada.");
  const after = db.prepare(`UPDATE reservations SET guest_name=?,comments=?,breakfast=?,check_out=?,status=?,
    platform_id=?,arrival_time=? WHERE id=? RETURNING *`)
    .get(name, comments, breakfast, end, status, platform, arrival, id);
  saveBreakfastDays(db, id, before, previous.check_in, end, breakfast, editing ? body.breakfast_days : undefined);
  if (editing && Array.isArray(body.guest_names)) {
    const update = db.prepare("UPDATE guests SET name=? WHERE id=? AND reservation_id=?");
    for (const guest of body.guest_names)
      if (!update.run(text(guest?.name, "Huésped", 100), integer(guest?.id, "Huésped"), id).changes)
        fail("Un huésped ya no pertenece a esta reserva.", 409);
  }
  if (end > previous.check_out || reopening) {
    const shared = db.prepare("SELECT owner_id,unit_id FROM reservation_shared_room_owner WHERE child_id=?").get(id);
    const occupiedBy = shared?.owner_id ?? id;
    const relevant = occupancyFor(db, occupiedBy).filter((span) => !shared || span.unit_id === shared.unit_id);
    const overlap = occupiedUnit(db);
    const active = db.prepare("SELECT 1 FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=? AND u.active=1 AND r.active=1");
    const from = reopening ? day : previous.check_out;
    if (end > from && !relevant.some((span) => span.starts_on < end && span.ends_on >= end))
      fail("La habitación vinculada ya no cubre las noches solicitadas.", 409);
    if (relevant.some((span) => span.ends_on > from && (!active.get(span.unit_id) ||
        overlap.get({ id: occupiedBy, unit: span.unit_id, start: span.starts_on < from ? from : span.starts_on, end: span.ends_on }))))
      fail("Una habitación o cama está ocupada o inhabilitada para esas noches.", 409);
    const sharedUnits = shared ? [{ unit_id: shared.unit_id }] :
      db.prepare("SELECT DISTINCT unit_id FROM reservation_shared_room_owner WHERE owner_id=?").all(id);
    for (const { unit_id } of sharedUnits) {
      const { capacity } = db.prepare("SELECT capacity FROM units WHERE id=?").get(unit_id);
      if (privateVacancy(db, occupiedBy, unit_id, capacity, from, end) < 0)
        fail("La habitación compartida supera su capacidad en las nuevas fechas.", 409);
    }
  }
  if (extension) setNightlyRates(db, after, previous.check_out, end, extensionRate);
  if (reopening) reverseDeparture(db, id, user);
  if (operational) recordDeparture(db, after, user);
  audit(db, user, reopening ? "reopen_stay" : operational ? "check_out" : extension ? "extend" : "update",
    "reservation", id, before, reservationSnapshot(db, after, nightRates(db, id)));
  return { id };
}

export function saveReservation(db, body, user, id = null, extension = false, operational = false, reopening = false) {
  return transaction(db, () => {
    const previous = id
      ? db.prepare("SELECT * FROM reservations WHERE id=?").get(id)
      : null;
    if (id && !previous) fail("Reserva inexistente.", 404);
    if (previous?.status === "no_show") fail("La reserva ya está marcada como No show.", 409);
    if (previous && staySplit(db, id))
      return updateLinkedStay(db, previous, body, user, extension, operational, reopening);
    const previousRooms = previous ? roomAssignments(db, id) : [];
    const extras = previous ? addedGuests(db, id) : [];
    const moves = previous ? movesFor(db, id) : [];
    if (reopening) {
      if (previous.status !== "checked_out" || body.expected_check_out !== previous.check_out)
        fail("La salida cambió. Vuelve a abrir la reserva.", 409);
      const departure = db.prepare("SELECT id FROM reservation_departures WHERE reservation_id=? AND reversed_at IS NULL").get(id);
      if ((departure?.id ?? null) !== body.expected_departure_id) fail("La salida cambió. Vuelve a abrir la reserva.", 409);
      if (!extension) {
        const day = localDay();
        if (previous.check_out < day) fail("Alarga la estadía hasta una fecha futura para revertir esta salida.", 409);
        const active = db.prepare("SELECT 1 FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=? AND u.active=1 AND r.active=1");
        const overlap = occupiedUnit(db);
        for (const span of occupancyFor(db, id)) {
          if (span.ends_on <= day) continue;
          if (!active.get(span.unit_id) || overlap.get({ unit: span.unit_id, id,
            start: span.starts_on < day ? day : span.starts_on, end: span.ends_on }))
            fail("Una de las plazas de la reserva ya no está disponible.", 409);
        }
        const rates = nightRates(db, id);
        const before = reservationSnapshot(db, previous, rates);
        db.prepare("UPDATE reservations SET status='in_house' WHERE id=?").run(id);
        reverseDeparture(db, id, user);
        audit(db, user, "reopen_stay", "reservation", id, before, { ...before, status: "in_house" });
        return { id };
      }
    }
    if (operational) {
      const allowed = previous.status === "pending" ? ["confirmed", "in_house"]
        : previous.status === "confirmed" ? ["in_house"] : previous.status === "in_house" ? ["checked_out"] : [];
      const payingStay = body.stay_payment && body.status === previous.status && previous.status !== "cancelled";
      if (!allowed.includes(body.status) && !payingStay && !(previous.status === "pending" && body.status === "pending" && body.advance_payment))
        fail("Esta operación no está disponible para la reserva.", 409);
      body = { ...previous, status: body.status, check_in_payment: body.check_in_payment, advance_payment: body.advance_payment, stay_payment: body.stay_payment,
        room_assignments: previousRooms.length ? previousRooms : undefined,
        unit_ids: db.prepare("SELECT unit_id FROM allocations WHERE reservation_id=?").all(id).map((row) => row.unit_id) };
    }
    let extensionRate;
    if (extension) {
      if (!reopening && !["pending", "confirmed", "in_house"].includes(previous.status))
        fail("Solo puedes alargar una reserva activa.", 409);
      if (body.expected_check_in !== previous.check_in || body.expected_check_out !== previous.check_out)
        fail("Las fechas de la reserva cambiaron. Vuelve a abrirla.", 409);
      const checkIn = date(body.check_in);
      const checkOut = date(body.check_out);
      if (reopening && (checkIn !== previous.check_in || checkOut <= localDay() || checkOut <= previous.check_out))
        fail("Conserva la llegada e indica una nueva salida futura.");
      if (checkIn > previous.check_in || checkOut < previous.check_out ||
          (checkIn === previous.check_in && checkOut === previous.check_out))
        fail("Agrega al menos una noche y conserva las fechas originales.");
      extensionRate = integer(body.extension_nightly_cents, "Tarifa de extensión", 0, MAX_NIGHTLY_CENTS);
      body = {
        ...previous, check_in: checkIn, check_out: checkOut, status: reopening ? "in_house" : previous.status,
        room_assignments: previousRooms.length ? previousRooms : undefined,
        unit_ids: db.prepare("SELECT unit_id FROM allocations WHERE reservation_id=?")
          .all(id).map((row) => row.unit_id),
      };
    }
    const group = body.room_assignments !== undefined &&
      (!Array.isArray(body.room_assignments) || body.room_assignments.length > 0);
    if (previous && group !== Boolean(previousRooms.length))
      fail("Conserva el tipo de reserva al editar.");
    const guestName = text(body.guest_name, "Huésped", 100),
      pax = integer(body.pax, "PAX", 1, group ? 1000000 : 30);
    const start = date(body.check_in),
      end = date(body.check_out);
    if (end <= start) fail("La salida debe ser posterior a la entrada.");
    const span = Date.parse(end) - Date.parse(start);
    if (span > 366 * 86400000)
      fail("La estadía puede tener hasta 366 noches.");
    const nightlyCents =
      previous &&
      (body.nightly_cents === undefined ||
        (body.nightly_cents === null && previous.nightly_cents === null))
        ? previous.nightly_cents
        : integer(body.nightly_cents, "Tarifa por noche", 0, MAX_NIGHTLY_CENTS);
    const arrivalTime = body.arrival_time ?? previous?.arrival_time ?? "";
    if (
      typeof arrivalTime !== "string" ||
      (arrivalTime && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(arrivalTime))
    )
      fail("Hora de llegada inválida.");
    const originalRates = previous ? nightRates(db, id) : {};
    const before = previous ? reservationSnapshot(db, previous, originalRates) : null;
    let nextRates = originalRates;
    const generated = previous ? db.prepare("SELECT day FROM reservation_night_rates WHERE reservation_id=? AND from_total=1")
      .all(id).map(({ day }) => day) : [];
    let totalDays = new Set(generated);
    const datesChanged = previous && (start !== previous.check_in || end !== previous.check_out);
    if (datesChanged) {
      const sameLength = span === Date.parse(previous.check_out) - Date.parse(previous.check_in);
      if (!extension && !sameLength && (start < previous.check_in || end > previous.check_out))
        fail("Usa Alargar estadía en el calendario para agregar noches con su propia tarifa.", 409);
      if (extension) {
        nextRates = { ...originalRates };
        for (const day of nightDates(start, end))
          if (day < previous.check_in || day >= previous.check_out) nextRates[day] = extensionRate;
      } else if (sameLength) {
        const shift = Date.parse(start) - Date.parse(previous.check_in);
        totalDays = new Set(generated.map((day) => new Date(Date.parse(day) + shift).toISOString().slice(0, 10)));
        nextRates = Object.fromEntries(Object.entries(originalRates).map(([day, rate]) =>
          [new Date(Date.parse(day) + shift).toISOString().slice(0, 10), rate]));
      } else {
        nextRates = Object.fromEntries(Object.entries(originalRates).filter(([day]) => day >= start && day < end));
      }
    }
    const agreeTotal = body.lodging_total_cents !== undefined;
    if (agreeTotal) {
      if (nightlyCents === null || extras.length || body.group_folio_by_room || previous?.group_folio_by_room ||
          Object.keys(originalRates).length !== generated.length)
        fail("Conserva los importes de las noches con tarifa especial y de las hojas por habitación.", 409);
      const nights = span / 86400000;
      const total = integer(body.lodging_total_cents, "Total acordado", nightlyCents ? 100 : 0, MAX_NIGHTLY_CENTS * nights);
      if (total % 100) fail("Indica el total de hospedaje en bolivianos enteros.");
      // Keep the quoted rate. Allocate the agreed bolivianos evenly, including any remainder.
      const base = Math.floor(total / 100 / nights);
      const remaining = (total / 100) % nights;
      let index = 0;
      nextRates = {};
      for (const day of nightDates(start, end)) {
        const amount = (base + Number(index++ < remaining)) * 100;
        if (amount !== nightlyCents) nextRates[day] = amount;
      }
      totalDays = new Set(Object.keys(nextRates));
    } else if (generated.length && nightlyCents !== previous.nightly_cents) {
      fail("Revisa el total acordado antes de cambiar la tarifa.", 409);
    }
    if (previous) {
      const paid = db
        .prepare(
          `SELECT p.lodging_day FROM folio_payment_balances p
        JOIN folios f ON f.id=p.folio_id
        WHERE f.reservation_id=? AND p.lodging_day IS NOT NULL AND p.voided=0 AND p.retained_cents>0`,
        )
        .all(id);
      if (agreeTotal && paid.length) fail("La reserva ya tiene abonos. Conserva el total de hospedaje.", 409);
      if (
        paid.some(
          (p) =>
            (nextRates[p.lodging_day] ?? nightlyCents) !== (originalRates[p.lodging_day] ?? previous.nightly_cents) ||
            p.lodging_day < start ||
            p.lodging_day >= end,
        )
      )
        fail(
          "Hay abonos de hospedaje. Conserva la tarifa y las noches con abonos, o anula el abono incorrecto en la hoja.",
          409,
        );
    }
    const platformId = integer(body.platform_id, "Plataforma");
    const platform = db
      .prepare("SELECT * FROM platforms WHERE id=?")
      .get(platformId);
    if (!platform || (!platform.active && previous?.platform_id !== platformId))
      fail("Selecciona una plataforma habilitada.");
    const requestedStatus = choice(
      body.status,
      ["pending", "confirmed", "in_house", "checked_out", "cancelled"],
      "Estado",
    );
    const operationDay = localDay();
    const directToday = !previous && platformId === 1 && start === operationDay;
    const status = directToday && requestedStatus === "confirmed" ? "in_house" : requestedStatus;
    if (previous?.status === "checked_out" && status === "in_house" && !reopening)
      fail("Usa Revertir salida para volver a abrir la estadía.", 409);
    const arrivalPayment = body.check_in_payment;
    const stayPayment = body.stay_payment;
    if (stayPayment != null && status === "cancelled")
      fail("No puedes cobrar una reserva cancelada.", 409);
    if (arrivalPayment != null && (status !== "in_house" ||
        !(directToday || ["pending", "confirmed"].includes(previous?.status))))
      fail("El cobro de la estadía solo se registra al confirmar la llegada.", 409);
    const advance = body.advance_payment;
    const canAdvance = group
      ? !previous && ["pending", "confirmed"].includes(requestedStatus)
      : previous?.status === "pending" && status === "pending";
    if (advance != null && !canAdvance)
      fail(group ? "Registra nuevos abonos desde la hoja de consumo del grupo."
        : "El adelanto se registra en una reserva pendiente.", 409);
    if ([advance, arrivalPayment, stayPayment].filter((payment) => payment != null).length > 1)
      fail("Registra un solo cobro al crear la reserva.", 409);
    const breakfast = integer(body.breakfast ?? previous?.breakfast ?? 0, "Desayuno", 0, 1);
    const mode = choice(
      body.folio_mode,
      ["shared", "individual"],
      "Tipo de cuenta",
    );
    if (group && mode !== "shared") fail("Para un grupo, elige una hoja conjunta o una hoja por habitación.");
    const splitByRoom = integer(body.group_folio_by_room ?? previous?.group_folio_by_room ?? 0, "Cuenta por habitación", 0, 1);
    if (splitByRoom && !group) fail("Las hojas por habitación requieren una reserva de grupo.");
    if (previous && previous.group_folio_by_room !== splitByRoom)
      fail("Usa Separar hojas por habitación para revisar y guardar la distribución.", 409);
    if (splitByRoom && [advance, arrivalPayment, stayPayment].some((payment) => payment != null))
      fail("Registra cada pago desde la hoja de su habitación.", 409);
    const holderInput = body.folio_holder ?? previous?.folio_holder ?? "";
    const holder = group ? guestName : typeof holderInput === "string" && !holderInput.trim()
      ? ""
      : text(holderInput, "Encargado de la cuenta", 100);
    const sharedTitle = holder || `Grupo de ${guestName}`;
    const comments =
      typeof body.comments === "string" ? body.comments.trim() : "";
    if (comments.length > 2000)
      fail("Las observaciones admiten hasta 2000 caracteres.");
    const places = new Map();
    const roomRates = new Map();
    if (group) {
      if (!Array.isArray(body.room_assignments) || body.room_assignments.length < 2)
        fail("Agrega al menos dos habitaciones o dormitorios a la reserva de grupo.");
      for (const item of body.room_assignments) {
        const roomId = integer(item?.room_id, "Habitación");
        const count = integer(item.pax, "Personas por habitación", 1, 30);
        if (!Array.isArray(item.unit_ids) || !item.unit_ids.length || item.unit_ids.length > 30 || places.has(roomId))
          fail("Indica las plazas de cada habitación una sola vez.");
        places.set(roomId, { count, unitIds: item.unit_ids });
        if (splitByRoom && !previous)
          roomRates.set(roomId, integer(item.room_nightly_cents, "Tarifa por habitación", 0, MAX_NIGHTLY_CENTS));
      }
      if ([...places.values()].reduce((sum, place) => sum + place.count, 0) !== pax)
        fail("El total de personas debe coincidir con la distribución por habitación.");
    }
    if (roomRates.size && [...roomRates.values()].reduce((sum, amount) => sum + amount, 0) !== nightlyCents)
      fail("La tarifa total debe coincidir con la suma de las tarifas de los cuartos.");
    if (previous && splitByRoom && (nightlyCents !== previous.nightly_cents || places.size !== previousRooms.length ||
        previousRooms.some((room) => places.get(room.room_id)?.count !== room.pax)))
      fail("Conserva las habitaciones, su PAX y las tarifas base de las hojas ya emitidas.", 409);
    const unitIds = group ? [...places.values()].flatMap((place) => place.unitIds) : body.unit_ids;
    const uniqueUnits = new Set(Array.isArray(unitIds) ? unitIds : []);
    if (
      !Array.isArray(unitIds) ||
      !unitIds.length ||
      (!group && unitIds.length > 30) ||
      uniqueUnits.size !== unitIds.length
    )
      fail("Selecciona las camas o la habitación.");
    const units = unitIds.map((id) =>
      db
        .prepare(
          "SELECT u.*,r.name AS room_name,r.type,r.active AS room_active FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?",
        )
        .get(integer(id, "Cama")),
    );
    if (body.bed_change != null) {
      if (datesChanged || status !== "in_house") fail("Guarda el cambio de cama con las fechas y el estado actuales.");
      changeBeds(db, previous, body.bed_change, operationDay);
    }
    const bedHistory = body.bed_change != null || Boolean(before?.bed_changes.length);
    const segmented = moves.length > 0 || bedHistory;
    if (previous?.status === "in_house" && previous.check_in <= operationDay && operationDay < previous.check_out &&
        before.units.some((u) => !uniqueUnits.has(u.unit_id) && units.some((v) => v?.room_id === u.room_id && v.type === "dorm")))
      fail("Cambia las camas desde la noche actual para conservar las noches anteriores.", 409);
    let keepHistory = false;
    if (previous && start === previous.check_in && end === previous.check_out && previous.pax === pax &&
        (status === "cancelled" || (end <= localDay() && status === previous.status))) {
      const savedUnits = db.prepare("SELECT unit_id FROM allocations WHERE reservation_id=?").all(id);
      keepHistory = savedUnits.length === uniqueUnits.size && savedUnits.every((unit) => uniqueUnits.has(unit.unit_id));
    }
    if (units.some((u) => !u || (!segmented && !keepHistory && (!u.active || !u.room_active))))
      fail("La habitación o la cama no está habilitada.");
    if (group) {
      const unitsById = new Map(units.map((unit) => [unit.id, unit]));
      for (const [roomId, { count, unitIds: assigned }] of places) {
        const first = unitsById.get(assigned[0]);
        if (assigned.some((id) => unitsById.get(id).room_id !== roomId))
          fail("Cada cama debe corresponder a su dormitorio.");
        const historical = keepHistory && previousRooms.some((place) => place.room_id === roomId && place.pax === count);
        if (first.type === "dorm" ? assigned.length !== count : assigned.length !== 1 || (!historical && count > first.capacity))
          fail(`Revisa las plazas asignadas en ${first.room_name}. Usa una cama por persona en dormitorios.`);
      }
    } else if (new Set(units.map((u) => u.room_id)).size !== 1) {
      fail("Elige Reserva de grupo para asignar más de una habitación.");
    } else if (
      units[0].type === "dorm" ? pax !== units.length : !moves.length && !keepHistory && pax > units[0].capacity
    )
      fail(
        "Asigna una cama por persona en dormitorios y respeta la capacidad de las privadas.",
      );
    // Half-open intervals: checkout day can be another guest's check-in day.
    if (segmented) {
      if ((moves.length && (start !== previous.check_in || end <= moves.at(-1).day)) ||
          (bedHistory && ((!extension && start !== previous.check_in) || before.bed_changes.some((c) => c.day >= end))) ||
          before.units.length !== uniqueUnits.size || before.units.some((unit) => !uniqueUnits.has(unit.unit_id)))
        fail("Conserva las plazas y las fechas de los cambios registrados.", 409);
      if (status !== "cancelled") {
        if (datesChanged) db.prepare("UPDATE reservations SET check_in=?,check_out=? WHERE id=?").run(start, end, id);
        const overlap = occupiedUnit(db);
        const find = db.prepare(`SELECT u.active,u.capacity,u.room_id,r.active AS room_active,r.type
          FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?`);
        for (const span of occupancyFor(db, id)) {
          if (overlap.get({ unit: span.unit_id, id, end: span.ends_on, start: span.starts_on }))
            fail("Una plaza del traslado está ocupada en esas fechas.", 409);
          const unit = find.get(span.unit_id);
          if (span.ends_on > operationDay && (!unit.active || !unit.room_active ||
              (unit.type === "private" && unit.capacity < (places.get(unit.room_id)?.count ?? pax))))
            fail("Una plaza del traslado ya no tiene capacidad o está inhabilitada.", 409);
        }
      }
    } else if (status !== "cancelled") {
      const overlap = occupiedUnit(db);
      for (const unit of units)
        if (overlap.get({ unit: unit.id, id: id ?? 0, end, start }))
          fail(
            group ? `${unit.room_name} · ${unit.label} ya está ocupada en esas fechas.`
              : "Hay una reserva que ocupa esas fechas. Elige otra cama o cambia el rango.",
            409,
          );
    }
    if (previous && (previous.pax !== pax || previous.folio_mode !== mode))
      fail(
        "En esta primera versión, PAX y tipo de cuenta quedan fijos al crear la reserva para conservar las hojas. Cancela y crea otra reserva si necesitas cambiarlos.",
      );
    if (extras.length) {
      const sameUnits = before.units.length === uniqueUnits.size && before.units.every((unit) => uniqueUnits.has(unit.unit_id));
      const samePlaces = previousRooms.every((room) => places.get(room.room_id)?.count === room.pax);
      if (!sameUnits || !samePlaces || (!extension && start !== previous.check_in) ||
          extras.some((guest) => guest.joined_on < start || guest.joined_on >= end))
        fail("Conserva la distribución y las fechas de los huéspedes incorporados.", 409);
      if (status !== "cancelled") {
        const overlap = occupiedUnit(db);
        const activeUnit = db.prepare(`SELECT u.capacity FROM units u JOIN rooms r ON r.id=u.room_id
          WHERE u.id=? AND u.active=1 AND r.active=1`);
        const countByUnit = new Map();
        for (const guest of extras) {
          if (bedHistory && db.prepare("SELECT r.type FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?").get(guest.unit_id).type === "dorm")
            continue; // Sus tramos ya se validaron con la cama efectiva de cada noche.
          if (overlap.get({ unit: guest.unit_id, id, end, start: guest.joined_on }))
            fail(`La plaza de ${guest.name} está ocupada en el nuevo rango.`, 409);
          else countByUnit.set(guest.unit_id, (countByUnit.get(guest.unit_id) ?? 0) + 1);
        }
        if (!keepHistory) {
          for (const [unitId, count] of countByUnit) {
            const capacity = activeUnit.get(unitId)?.capacity ?? 0;
            const assigned = units.find((unit) => unit.id === unitId);
            const originalPax = assigned ? places.get(assigned.room_id)?.count ?? pax : 0;
            if (originalPax + count > capacity)
              fail("Una plaza de los huéspedes incorporados ya no está habilitada o excede la capacidad.", 409);
          }
        }
      }
      validateExtraRates(extras, start, end, nightlyCents, nextRates);
    }
    if (!id) {
      id = Number(
        db
          .prepare(
            "INSERT INTO reservations(guest_name,pax,check_in,check_out,platform_id,status,folio_mode,comments,created_by,nightly_cents,arrival_time,breakfast,folio_holder,group_folio_by_room) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          )
          .run(
            guestName,
            pax,
            start,
            end,
            platformId,
            status,
            mode,
            comments,
            user.id,
            nightlyCents,
            arrivalTime,
            breakfast,
            holder,
            splitByRoom,
          ).lastInsertRowid,
      );
      const names = Array.isArray(body.guest_names) ? body.guest_names : [];
      const guestInsert = db.prepare(
        "INSERT INTO guests(reservation_id,name) VALUES(?,?)",
      );
      for (let i = 0; i < pax; i++) {
        const name =
          i === 0 && !group
            ? guestName
            : names[i]
              ? text(names[i], "Nombre del huésped", 100)
              : `${group ? "Huésped" : "Acompañante"} ${i + 1}`;
        guestInsert.run(id, name);
      }
    } else {
      db.prepare(
        "UPDATE reservations SET guest_name=?,check_in=?,check_out=?,platform_id=?,status=?,comments=?,nightly_cents=?,arrival_time=?,breakfast=?,folio_holder=? WHERE id=?",
      ).run(
        guestName,
        start,
        end,
        platformId,
        status,
        comments,
        nightlyCents,
        arrivalTime,
        breakfast,
        holder,
        id,
      );
      const first = db
        .prepare(
          "SELECT id FROM guests WHERE reservation_id=? ORDER BY id LIMIT 1",
        )
        .get(id);
      const updateGuest = db.prepare("UPDATE guests SET name=? WHERE id=?");
      if (!group) updateGuest.run(guestName, first.id);
      else if (Array.isArray(body.guest_names)) {
        const guests = db.prepare("SELECT id FROM guests WHERE reservation_id=? AND joined_on IS NULL ORDER BY id").all(id);
        guests.forEach((guest, index) => {
          const name = body.guest_names[index];
          updateGuest.run(name ? text(name, "Nombre del huésped", 100) : `Huésped ${index + 1}`, guest.id);
        });
      }
      if (mode === "shared" && !splitByRoom)
        db.prepare("UPDATE folios SET title=? WHERE reservation_id=?").run(
          sharedTitle,
          id,
        );
      else if (mode === "individual")
        db.prepare("UPDATE folios SET title=? WHERE guest_id=?").run(
          guestName,
          first.id,
        );
      db.prepare("DELETE FROM allocations WHERE reservation_id=?").run(id);
    }
    const allocate = db.prepare("INSERT INTO allocations(reservation_id,unit_id,pax) VALUES(?,?,?)");
    for (const unit of units)
      allocate.run(id, unit.id, group ? (unit.type === "dorm" ? 1 : places.get(unit.room_id).count) : null);
    saveBreakfastDays(db, id, before, start, end, breakfast, body.breakfast_days);
    if (roomRates.size) createRoomFolios(db, id, roomRates, user);
    if (!splitByRoom && (group || ["confirmed", "in_house", "checked_out"].includes(status) || advance != null || stayPayment != null))
      ensureReservationFolios(db, id, mode, sharedTitle, user);
    if (agreeTotal || (datesChanged && (extension || Object.keys(originalRates).length))) {
      db.prepare("DELETE FROM reservation_night_rates WHERE reservation_id=?").run(id);
      const insert = db.prepare("INSERT INTO reservation_night_rates(reservation_id,day,nightly_cents,from_total) VALUES(?,?,?,?)");
      for (const [day, rate] of Object.entries(nextRates)) insert.run(id, day, rate, Number(totalDays.has(day)));
    }
    const checkingIn = !reopening && status === "in_house" && previous?.status !== "in_house";
    const checkingOut = status === "checked_out" && previous?.status !== "checked_out";
    if (checkingIn && !previous?.checked_in_by) {
      db.prepare("UPDATE reservations SET checked_in_by=?, checked_in_at=? WHERE id=?")
        .run(user.id, new Date().toISOString(), id);
    }
    if (previous?.status === "checked_out" && status !== "checked_out") reverseDeparture(db, id, user);
    if (checkingOut) recordDeparture(db, { id, check_out: end }, user);
    const action = !previous ? "create" : reopening ? "reopen_stay" : extension ? "extend" : checkingIn ? "check_in" :
      status === "cancelled" && previous.status !== status ? "cancel" :
      checkingOut ? "check_out" : body.bed_change ? "change_bed" : "update";
    const after = reservationSnapshot(db, db.prepare("SELECT * FROM reservations WHERE id=?").get(id), nextRates);
    audit(db, user, action, "reservation", id, before, after);
    if (!previous && checkingIn) audit(db, user, "check_in", "reservation", id, null, after);
    if (!previous && checkingOut) audit(db, user, "check_out", "reservation", id, null, after);
    if (arrivalPayment != null) {
      recordStayPayment(db, id, { ...arrivalPayment, day: operationDay }, user, arrivalPayment.amount_cents);
    }
    if (stayPayment != null) {
      const expected = integer(stayPayment.amount_cents, "Saldo de hospedaje", 1, Number.MAX_SAFE_INTEGER);
      recordStayPayment(db, id, { ...stayPayment, day: operationDay, full_stay: true }, user, expected);
    }
    if (advance != null) {
      const expected = integer(advance.expected_balance_cents, "Saldo esperado", 1, Number.MAX_SAFE_INTEGER);
      recordStayPayment(db, id, { ...advance, day: operationDay }, user, expected);
    }
    return { id };
  });
}
function roomSplitPlan(db, id) {
  const reservation = db.prepare("SELECT * FROM reservations WHERE id=?").get(id);
  if (!reservation) fail("Reserva inexistente.", 404);
  const rooms = roomAssignments(db, id);
  if (rooms.length < 2 || reservation.folio_mode !== "shared" || reservation.group_folio_by_room ||
      ["cancelled", "no_show"].includes(reservation.status))
    fail("La reserva debe ser de grupo y tener una hoja conjunta vigente.", 409);
  const folio = db.prepare("SELECT * FROM folios WHERE reservation_id=? AND guest_id IS NULL AND assigned_room_id IS NULL").get(id);
  if (!folio) fail("No se encontró la hoja conjunta de la reserva.", 409);
  const paidNight = db.prepare(`SELECT 1 FROM folio_payments WHERE folio_id=? AND lodging_day IS NOT NULL
    AND voided=0 LIMIT 1`).get(folio.id);
  if (paidNight)
    fail("La hoja ya tiene abonos de hospedaje registrados. La separación requiere conciliar esos abonos. La reserva y sus pagos se conservan.", 409);
  const services = db.prepare(`SELECT s.id,s.day,s.service,s.detail,s.total_cents,
    COALESCE((SELECT SUM(p.retained_cents) FROM folio_payment_balances p WHERE p.service_id=s.id AND p.voided=0),0) AS paid_cents
    FROM folio_services s WHERE s.folio_id=? AND s.voided=0 ORDER BY s.day,s.id`).all(folio.id);
  const nightly = reservation.nightly_cents ?? 0;
  const rates = nightRates(db, id);
  let pax = 0;
  const suggested = rooms.map((room) => {
    const previous = Math.floor(nightly * pax / reservation.pax);
    pax += room.pax;
    return { ...room, nightly_cents: Math.floor(nightly * pax / reservation.pax) - previous };
  });
  const version = createHash("sha256").update(JSON.stringify([reservation, folio, rooms, rates, services, addedGuests(db, id)]))
    .digest("hex");
  return { reservation, folio, rates, version, rooms: suggested, services };
}

function splitGroupFolios(db, id, body, user) {
  return transaction(db, () => {
    const plan = roomSplitPlan(db, id);
    if (body.version !== plan.version) fail("La reserva o su hoja cambió. Vuelve a abrir la separación y revisa los datos.", 409);
    if (!Array.isArray(body.rooms) || body.rooms.length !== plan.rooms.length ||
        !Array.isArray(body.services) || body.services.length !== plan.services.length)
      fail("Indica la tarifa de cada cuarto y la habitación de cada consumo.");
    const rates = new Map(body.rooms.map((room) =>
      [integer(room?.room_id, "Habitación"), integer(room?.nightly_cents, "Tarifa por habitación", 0, MAX_NIGHTLY_CENTS)]));
    if (!plan.rooms.every((room) => rates.has(room.room_id)) ||
        [...rates.values()].reduce((total, rate) => total + rate, 0) !== (plan.reservation.nightly_cents ?? 0))
      fail("La suma de tarifas por habitación debe coincidir con la tarifa original.");
    const services = new Map(body.services.map((service) =>
      [integer(service?.id, "Consumo"), integer(service?.room_id, "Habitación del consumo")]));
    if (!plan.services.every((service) => rates.has(services.get(service.id))))
      fail("Asigna cada consumo registrado a una habitación del grupo.");

    const before = reservationSnapshot(db, plan.reservation, plan.rates);
    const firstRoom = plan.rooms[0].room_id;
    const original = db.prepare(`UPDATE folios SET assigned_room_id=?,room_nightly_cents=?,title=(SELECT name FROM rooms WHERE id=?)
      WHERE id=? RETURNING *`).get(firstRoom, rates.get(firstRoom), firstRoom, plan.folio.id);
    audit(db, user, "assign_room", "folio", original.id, plan.folio, original);
    rates.delete(firstRoom);
    createRoomFolios(db, id, rates, user);
    const folioIds = new Map(db.prepare("SELECT assigned_room_id,id FROM folios WHERE reservation_id=?").all(id)
      .map((folio) => [folio.assigned_room_id, folio.id]));
    const updateService = db.prepare("UPDATE folio_services SET folio_id=? WHERE id=?");
    const updatePayments = db.prepare("UPDATE folio_payments SET folio_id=? WHERE service_id=?");
    for (const [serviceId, roomId] of services) {
      const folioId = folioIds.get(roomId);
      if (folioId === original.id) continue;
      updateService.run(folioId, serviceId);
      updatePayments.run(folioId, serviceId);
      audit(db, user, "assign_room", "folio_service", serviceId, { folio_id: original.id }, { folio_id: folioId });
    }
    const reservation = db.prepare("UPDATE reservations SET group_folio_by_room=1 WHERE id=? RETURNING *").get(id);
    audit(db, user, "split_room_folios", "reservation", id, before, reservationSnapshot(db, reservation, plan.rates));
    return { id };
  });
}

function partialStayPlan(db, id, requestedDay) {
  const r = db.prepare("SELECT * FROM reservations WHERE id=?").get(id);
  if (!r) fail("Reserva inexistente.", 404);
  if (r.status !== "in_house" || r.pax < 2 || r.folio_mode !== "shared" ||
      roomAssignments(db, id).length || addedGuests(db, id).length)
    fail("Elige una estadía En casa de un solo cuarto, con dos o más personas y una hoja conjunta.", 409);
  const day = date(requestedDay);
  if (day < localDay() || day < r.check_in || day >= r.check_out)
    fail("Elige una fecha entre hoy y la última noche de la reserva.");
  const outbound = partialStayDetails(db, id).filter((split) => split.source_id === id);
  if (outbound.some((split) => split.day > day))
    fail("Elige una noche desde la última separación programada.", 409);
  const released = new Set(outbound.flatMap((split) => split.guest_ids));
  const shared = db.prepare("SELECT unit_id FROM reservation_shared_room_owner WHERE child_id=? AND starts_on<=?").get(id, day);
  const spans = shared ? [{ unit_id: shared.unit_id, ends_on: r.check_out }] :
    occupancyFor(db, id).filter((span) => span.starts_on <= day && day < span.ends_on)
    .sort((a, b) => a.original_unit_id - b.original_unit_id);
  if (!spans.length || spans.some((span) => span.ends_on < r.check_out))
    fail("La reserva tiene cambios de cuarto o cama posteriores a esa fecha.", 409);
  const place = db.prepare(`SELECT u.room_id,r.type FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?`);
  const room = place.get(spans[0].unit_id);
  if (spans.some((span) => place.get(span.unit_id).room_id !== room.room_id) ||
      spans.length !== (room.type === "dorm" ? r.pax - released.size : 1))
    fail("La distribución de plazas ya no coincide con el PAX de la reserva.", 409);
  const guests = db.prepare("SELECT id,name FROM guests WHERE reservation_id=? ORDER BY id").all(id)
    .filter((guest) => !released.has(guest.id));
  if (guests.length !== r.pax - released.size || guests.length < 2)
    fail("Se necesitan al menos dos huéspedes en la parte de la reserva que todavía puedes dividir.", 409);
  const people = guests.map((guest, i) => ({ ...guest, unit_id: spans[room.type === "dorm" ? i : 0].unit_id,
    slot: room.type === "dorm" ? spans[i].slot : null }));
  const folio = db.prepare("SELECT id FROM folios WHERE reservation_id=? AND guest_id IS NULL").get(id);
  if (!folio) fail("La reserva no tiene una hoja conjunta.", 409);
  const rates = nightRates(db, id);
  const nights = lodgingForSplit(db, folio.id, day);
  const version = createHash("sha256").update(JSON.stringify([r, day, room, people, rates, nights])).digest("hex");
  return { r, room, people, rates, nights, version, day, nightly: rates[day] ?? r.nightly_cents ?? 0 };
}

function splitPartialStay(db, id, body, user) {
  return transaction(db, () => {
    const plan = partialStayPlan(db, id, body.day);
    const { r, room, people, rates, nights, day, version } = plan;
    if (body.version !== version) fail("La reserva o sus abonos cambiaron. Vuelve a revisar la separación.", 409);
    const mode = choice(body.mode, ["keep", "move"], "Tipo de separación");
    if (!Array.isArray(body.guest_ids) || !body.guest_ids.length || body.guest_ids.length >= people.length)
      fail("Selecciona quiénes pasan a la nueva hoja y deja al menos una persona en la original.");
    const ids = new Set(body.guest_ids.map((id) => integer(id, "Huésped")));
    const selected = people.filter((guest) => ids.has(guest.id));
    if (selected.length !== body.guest_ids.length) fail("Selecciona huéspedes distintos de esta reserva.");
    const remainingRate = integer(body.source_nightly_cents, "Tarifa de origen", 0, MAX_NIGHTLY_CENTS);
    const targetRate = integer(body.target_nightly_cents, "Tarifa de la nueva hoja", 0, MAX_NIGHTLY_CENTS);
    const credit = integer(body.credit_cents, "Abono a trasladar", 0, MAX_NIGHTLY_CENTS * 366);
    const sharedUnit = mode === "keep" && room.type === "private" ? selected[0].unit_id : null;
    const share = mode === "move" && body.share_with_reservation_id != null ? integer(body.share_with_reservation_id, "Reserva anfitriona") : null;
    const roomUnits = mode === "keep" ? selected.map((guest) => guest.unit_id) : body.unit_ids;
    const find = db.prepare("SELECT u.*,r.active AS room_active,r.type FROM units u JOIN rooms r ON r.id=u.room_id WHERE u.id=?");
    if (!sharedUnit) {
      if (!Array.isArray(roomUnits) || !roomUnits.length || roomUnits.length > 30 || new Set(roomUnits).size !== roomUnits.length)
        fail("Selecciona las plazas del grupo que se separa.");
      const units = roomUnits.map((id) => find.get(integer(id, "Plaza")));
      const first = units[0];
      if (units.some((u) => !u?.active || !u.room_active || u.room_id !== first?.room_id) ||
          (mode === "move" && first.room_id === room.room_id) ||
          (first.type === "private" ? units.length !== 1 || selected.length > first.capacity : units.length !== selected.length))
        fail("Elige un cuarto distinto con capacidad suficiente o una cama habilitada por persona.");
      const overlap = occupiedUnit(db);
      if (share) validatePrivateShare(db, id, share, first.id, selected.length, day, r.check_out);
      else if (units.some((unit) => overlap.get({ unit: unit.id, id, start: day, end: r.check_out })))
        fail("El cuarto o una cama ya está ocupada en esas fechas.", 409);
    }
    const before = reservationSnapshot(db, r, rates);
    const holder = text(body.holder, "Encargado de la nueva hoja", 100);
    const child = db.prepare(`INSERT INTO reservations(guest_name,pax,check_in,check_out,platform_id,status,
      folio_mode,created_by,nightly_cents,breakfast,folio_holder,checked_in_by,checked_in_at)
      VALUES(?,?,?,?,?,'in_house','shared',?,?,?,?,?,?) RETURNING *`)
      .get(holder, selected.length, day, r.check_out, r.platform_id, user.id, targetRate, r.breakfast, holder, user.id, new Date().toISOString());
    saveBreakfastDays(db, child.id, null, day, r.check_out, r.breakfast, before.breakfast_days.filter((morning) => morning > day));
    db.prepare("INSERT INTO reservation_splits(child_id,source_id,day,shared_unit_id) VALUES(?,?,?,?)")
      .run(child.id, id, day, sharedUnit);
    const copy = db.prepare("INSERT INTO guests(reservation_id,name) VALUES(?,?)");
    const link = db.prepare("INSERT INTO reservation_split_guests(child_id,guest_id,released_slot) VALUES(?,?,?)");
    for (const guest of selected) {
      copy.run(child.id, guest.name);
      link.run(child.id, guest.id, guest.slot);
    }
    if (share) db.prepare("INSERT INTO reservation_private_shares(reservation_id,owner_id,unit_id,day) VALUES(?,?,?,?)")
      .run(child.id, share, roomUnits[0], day);
    if (!sharedUnit && !share) {
      const allocate = db.prepare("INSERT INTO allocations(reservation_id,unit_id) VALUES(?,?)");
      for (const unitId of roomUnits) allocate.run(child.id, unitId);
    }
    ensureReservationFolios(db, child.id, "shared", holder, user);
    const target = db.prepare("SELECT id FROM folios WHERE reservation_id=?").get(child.id);
    applyLodgingSplit(db, id, target.id, day, r.check_out, remainingRate, targetRate, credit, nights);
    audit(db, user, "create", "reservation", child.id, null, reservationSnapshot(db, child, {}));
    audit(db, user, "split_stay", "reservation", id, before, {
      ...reservationSnapshot(db, r, nightRates(db, id)), child_id: child.id,
      guest_ids: selected.map((guest) => guest.id), mode, day, credit_cents: credit,
    });
    return { id: child.id };
  });
}

export function reservationModule(db) {
  const router = Router();
  router.get("/", (req, res) => res.json(listReservations(db, canSeeSuperadmin(req.user))));
  router.get("/:id/private-destinations", (req, res) => {
    const start = date(req.query.day), end = date(req.query.end);
    const id = integer(Number(req.params.id), "Reserva");
    if (start < localDay() || end <= start || Date.parse(end) - Date.parse(start) > 366 * 86400000)
      fail("Elige las fechas del traslado para consultar las plazas.");
    res.json(availablePrivateShares(db, id, start, end));
  });
  router.get("/breakfast", (req, res) => {
    const day = date(req.query.day);
    // Breakfast is served the morning after each booked night, including checkout.
    const guests = db.prepare(`
      WITH stays AS (
        SELECT * FROM reservations r WHERE status NOT IN ('cancelled','no_show') AND check_in<? AND check_out>=?
          AND (breakfast=1 OR EXISTS(SELECT 1 FROM reservation_breakfast_days b WHERE b.reservation_id=r.id AND b.day=?))
      ), people AS (
        SELECT g.*, ROW_NUMBER() OVER (PARTITION BY g.reservation_id ORDER BY g.id) AS position
        FROM guests g JOIN stays r ON r.id=g.reservation_id WHERE g.joined_on IS NULL
        AND NOT EXISTS (SELECT 1 FROM reservation_split_guests sg JOIN reservation_splits sp ON sp.child_id=sg.child_id
          WHERE sp.source_id=r.id AND sg.guest_id=g.id AND sp.day<?)
      ), rooms_for_stay AS (
        SELECT r.id AS reservation_id,u.room_id,COALESCE(SUM(a.pax),r.pax) AS pax
        FROM stays r JOIN reservation_occupancy o ON o.reservation_id=r.id AND o.extra=0
          AND o.starts_on<o.ends_on AND o.starts_on<? AND o.ends_on>=?
        JOIN units u ON u.id=o.unit_id LEFT JOIN allocations a ON a.reservation_id=r.id AND a.unit_id=o.original_unit_id
        GROUP BY r.id,u.room_id
        UNION ALL
        SELECT r.id,u.room_id,r.pax FROM stays r JOIN reservation_shared_room_owner sp ON sp.child_id=r.id AND sp.starts_on<?
        JOIN units u ON u.id=sp.unit_id
      ), places AS (
        SELECT *,SUM(pax) OVER (PARTITION BY reservation_id ORDER BY room_id) AS last_position
        FROM rooms_for_stay
      )
      SELECT g.id,g.name,r.id AS reservation_id,r.guest_name AS holder,r.status,room.name AS room_name
      FROM stays r JOIN people g ON g.reservation_id=r.id
      JOIN places p ON p.reservation_id=r.id AND g.position BETWEEN p.last_position-p.pax+1 AND p.last_position
      JOIN rooms room ON room.id=p.room_id
      UNION ALL
      SELECT g.id,g.name,r.id AS reservation_id,r.guest_name AS holder,r.status,room.name AS room_name
      FROM stays r JOIN guests g ON g.reservation_id=r.id JOIN units u ON u.id=g.unit_id
      JOIN rooms room ON room.id=u.room_id WHERE g.joined_on<?
      ORDER BY room_name,reservation_id,g.id
    `).all(day, day, day, day, day, day, day, day);
    res.json(guests);
  });
  router.post("/", (req, res) =>
    res.status(201).json(saveReservation(db, req.body, req.user)),
  );
  router.get("/:id/partial-stay", (req, res) => {
    const { r, room, people, nights, version, day, nightly } =
      partialStayPlan(db, integer(Number(req.params.id), "Reserva"), req.query.day);
    res.json({ day, version, room, people, nightly_cents: nightly, check_out: r.check_out,
      nights: nights.map(({ day, adjustment_cents, paid_cents, available }) =>
        ({ day, adjustment_cents, paid_cents,
          transferable_cents: available.reduce((sum, payment) => sum + payment.retained_cents, 0) })) });
  });
  router.post("/:id/partial-stay", (req, res) =>
    res.status(201).json(splitPartialStay(db, integer(Number(req.params.id), "Reserva"), req.body, req.user)),
  );
  router.get("/:id/room-folios/split", (req, res) => {
    const { version, rooms, services, reservation } = roomSplitPlan(db, integer(Number(req.params.id), "Reserva"));
    res.json({ version, rooms, services, nightly_cents: reservation.nightly_cents ?? 0 });
  });
  router.post("/:id/room-folios/split", (req, res) =>
    res.json(splitGroupFolios(db, integer(Number(req.params.id), "Reserva"), req.body, req.user)),
  );
  router.post("/:id/extend", (req, res) =>
    res.json(saveReservation(db, req.body, req.user, integer(Number(req.params.id), "Reserva"), true)),
  );
  router.post("/:id/reopen", (req, res) =>
    res.json(saveReservation(db, req.body, req.user, integer(Number(req.params.id), "Reserva"), req.body.check_out !== undefined, false, true)),
  );
  router.post("/:id/reverse-no-show", (req, res) =>
    res.json(reverseNoShow(db, integer(Number(req.params.id), "Reserva"), req.body, req.user)),
  );
  router.post("/:id/operation", (req, res) =>
    res.json(saveReservation(db, req.body, req.user, integer(Number(req.params.id), "Reserva"), false, true)),
  );
  router.post("/:id/guests", (req, res) =>
    res.status(201).json(addGuest(db, integer(Number(req.params.id), "Reserva"), req.body, req.user)),
  );
  router.post("/:id/move", (req, res) =>
    res.json(moveReservation(db, integer(Number(req.params.id), "Reserva"), req.body, req.user)),
  );
  router.put("/:id", (req, res) =>
    res.json(
      saveReservation(
        db,
        req.body,
        req.user,
        integer(Number(req.params.id), "Reserva"),
      ),
    ),
  );
  return router;
}
