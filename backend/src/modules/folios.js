import { Router } from "express";
import { transaction } from "../core/database.js";
import {
  audit,
  choice,
  date,
  fail,
  integer,
  text,
} from "../core/validation.js";
import { lodgingShare, MAX_NIGHTLY_CENTS, nightDates, nightRates } from "./lodging.js";
import { lodgingPaymentMethods, foreignPaymentMethods, cardSurcharge, roundBolivianos, localDay } from "../core/charges.js";
import { canSeeSuperadmin } from "./users.js";
import { turnFor } from "./shifts.js";

import { euroPaymentRate, paymentRate } from "./bcb.js";
import { changeBox } from "./cash.js";

function foreignReceipt(db, body) {
  if (!foreignPaymentMethods.includes(body.method)) return null;
  const rate = body.method === "Euros"
    ? euroPaymentRate(db)?.scaled_rate
    : paymentRate(db)?.scaled_rate;
  if (!rate || rate !== body.scaled_rate) fail("Revisa el tipo de cambio y vuelve a abrir el cobro.", 409);
  const received = integer(body.foreign_cents ?? body.usd_cents, "Importe recibido en moneda extranjera", 1, 100_000_000);
  const converted = Number((BigInt(received) * BigInt(rate) + 5000n) / 10000n);
  const agreed = body.agreed_cents == null ? converted : integer(body.agreed_cents, "Equivalente acordado", 100, 100_000_000);
  if (body.agreed_cents != null && agreed % 100 !== 0) fail("El equivalente acordado debe estar en bolivianos enteros.");
  const changeRounding = choice(body.change_rounding ?? "exact", ["exact", "down", "up"], "Redondeo del vuelto");
  return { rate, received, converted, agreed, changeRounding };
}

function paymentAmounts(db, body, requested, balance) {
  const receipt = foreignReceipt(db, body);
  const charge = roundBolivianos(requested, body.charge_rounding);
  const adjustment = charge - requested;
  if (adjustment && requested !== balance) fail("El redondeo del cargo requiere cobrar el saldo completo.");
  const amount = roundedPaymentAmount(body, charge, receipt);
  if (adjustment && amount !== charge) fail("El ajuste del cargo requiere cubrir todo el importe redondeado.");
  const surcharge = cardSurcharge(amount, body.method, body.card_rounding);
  return { receipt, adjustment, amount, surcharge };
}

function roundedPaymentAmount(body, amount, receipt) {
  if (receipt && body.agreed_cents != null && receipt.agreed < amount)
    return receipt.agreed;
  if (body.round_usd_down !== true && body.round_foreign_down !== true) return amount;
  if ((body.round_usd_down === true && body.method !== "Dólares") || !receipt ||
      receipt.received !== Math.floor(amount * 100 / receipt.rate) * 100)
    fail("El redondeo hacia abajo debe usar el importe en moneda extranjera sin centavos calculado para este cobro.");
  if (receipt.converted < 1) fail("El abono redondeado debe cubrir al menos un centavo de boliviano.");
  return Math.min(amount, receipt.converted);
}

function recordForeign(db, id, body, amount, turnId, receipt) {
  if (!receipt) return;
  const { rate, received, converted, agreed, changeRounding } = receipt;
  const exact = agreed - amount;
  if (exact < 0) fail("El importe recibido no cubre el importe del cobro.");
  const change = changeRounding === "up" ? Math.ceil(exact / 100) * 100
    : changeRounding === "down" ? Math.floor(exact / 100) * 100 : exact;
  const box = changeBox(db, turnId, change, body.change_box);
  db.prepare(`INSERT INTO foreign_receipts(payment_id,foreign_cents,scaled_rate,converted_cents,change_cents,change_box,agreed_cents)
    VALUES(?,?,?,?,?,?,?)`).run(id, received, rate, converted, change, box, agreed === converted ? null : agreed);
}

const folioQuery = `SELECT f.*, r.guest_name,r.pax,r.check_in,r.check_out,r.status,
  r.folio_mode,r.nightly_cents,r.arrival_time,p.name AS platform_name,
  (SELECT SUM(a.pax) FROM allocations a JOIN units u ON u.id=a.unit_id
    WHERE a.reservation_id=r.id AND u.room_id=f.assigned_room_id) AS room_pax,
  extra.joined_on,extra.unit_id AS extra_unit_id,extra.nightly_cents AS extra_nightly_cents,
  (SELECT COUNT(*) FROM guests g WHERE g.reservation_id=r.id AND g.id<f.guest_id) AS position
  FROM folios f JOIN reservations r ON r.id=f.reservation_id
  JOIN platforms p ON p.id=r.platform_id LEFT JOIN guests extra ON extra.id=f.guest_id`;
const MAX_STAY_CENTS = MAX_NIGHTLY_CENTS * 366;

function paymentDetails(body) {
  return { day: date(body.day), method: choice(body.method, lodgingPaymentMethods, "Medio de pago") };
}

function insertPayment(db, user, folioId, row, { day, method }, amount, surcharge, groupId = null, turnId = turnFor(db, user), adjustment = 0) {
  if (method === "A/C CAMILO" && !row.lodging_day) fail("A/C CAMILO solo cubre hospedaje.");
  const result = db.prepare(`INSERT INTO folio_payments
    (folio_id,lodging_day,service_id,day,amount_cents,method,user_id,surcharge_cents,group_id,turn_id,charge_adjustment_cents)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(folioId, row.lodging_day, row.service_id, day,
    amount, method, user.id, surcharge, groupId, turnId, adjustment);
  return Number(result.lastInsertRowid);
}

export function reservationFolioBalances(db, reservationId) {
  const balances = db.prepare(`${folioQuery} WHERE f.reservation_id=? ORDER BY f.assigned_room_id`).all(reservationId)
    .map((folio) => ({ id: folio.id, room_id: folio.assigned_room_id, pax: folio.room_pax, nightly_cents: folio.room_nightly_cents,
      balance_cents: entries(db, folio).reduce((due, row) => due + Math.max(0, row.balance_cents), 0) }));
  return {
    folio_balance_cents: balances.reduce((sum, row) => sum + row.balance_cents, 0),
    folio_balances: Object.fromEntries(balances.map((row) => [row.id, row.balance_cents])),
    room_folios: balances.filter((row) => row.room_id !== null),
  };
}

function paymentSnapshot(db, id, group = false) {
  const payment = db.prepare(`SELECT id,folio_id,lodging_day,service_id,day,amount_cents,
    method,voided,surcharge_cents,group_id,turn_id,charge_adjustment_cents FROM folio_payments WHERE id=?`).get(id);
  if (foreignPaymentMethods.includes(payment.method)) Object.assign(payment, db.prepare("SELECT * FROM foreign_receipts WHERE payment_id=?").get(id));
  if (!group) return payment;
  const { folio_id, lodging_day, service_id, ...receipt } = payment;
  const applications = db.prepare(`SELECT folio_id, SUM(amount_cents) AS amount_cents, SUM(charge_adjustment_cents) AS charge_adjustment_cents
    FROM folio_payments WHERE group_id=? GROUP BY folio_id ORDER BY folio_id`).all(id);
  return {
    ...receipt,
    amount_cents: applications.reduce((sum, row) => sum + row.amount_cents, 0),
    charge_adjustment_cents: applications.reduce((sum, row) => sum + row.charge_adjustment_cents, 0),
    applications,
  };
}

function findFolio(db, id) {
  const folio = db.prepare(`${folioQuery} WHERE f.id=?`).get(id);
  if (!folio) fail("Hoja de consumo inexistente.", 404);
  return folio;
}

function lodgingForFolio(db, folio) {
  const extras = folio.guest_id === null ? db.prepare(`SELECT g.joined_on,g.nightly_cents
    FROM guests g JOIN units u ON u.id=g.unit_id WHERE g.reservation_id=? AND g.joined_on IS NOT NULL
      AND (? IS NULL OR u.room_id=?)`).all(folio.reservation_id, folio.assigned_room_id, folio.assigned_room_id) : [];
  let share = (nightly) => lodgingShare(nightly, folio.pax, folio.guest_id === null ? null : folio.position);
  if (folio.assigned_room_id !== null) {
    const rooms = db.prepare(`${folioQuery} WHERE f.reservation_id=? AND f.assigned_room_id IS NOT NULL
      ORDER BY f.assigned_room_id`).all(folio.reservation_id);
    const weight = (room) => folio.nightly_cents > 0 ? room.room_nightly_cents : room.room_pax;
    const start = rooms.filter((room) => room.assigned_room_id < folio.assigned_room_id)
      .reduce((sum, room) => sum + weight(room), 0);
    const end = start + weight(folio);
    const all = folio.nightly_cents || folio.pax;
    // Subtract adjacent proportional totals so the rooms always add up to the exact group rate.
    share = (nightly) => Number(BigInt(nightly) * BigInt(end) / BigInt(all) - BigInt(nightly) * BigInt(start) / BigInt(all));
  }
  return (day, nightly) => {
    const added = extras.filter((guest) => guest.joined_on <= day);
    const total = folio.extra_nightly_cents ?? (share(nightly ?? 0) + added.reduce((sum, guest) => sum + guest.nightly_cents, 0));
    return { added, total };
  };
}

function entries(db, folio, full = 0) {
  const rows = db
    .prepare(
      `SELECT s.id AS service_id, NULL AS lodging_day, s.day, s.service,
    s.detail, s.total_cents, s.total_cents AS base_total_cents, EXISTS(SELECT 1 FROM pop_movements m WHERE m.folio_service_id=s.id) AS pub_charge,
    CASE WHEN u.role='superadmin' AND NOT ? THEN 'Atatau' ELSE u.name END AS author
    FROM folio_services s JOIN users u ON u.id=s.user_id WHERE s.folio_id=? AND s.voided=0`,
    )
    .all(full, folio.id);
  const overrides = nightRates(db, folio.reservation_id);
  const lodging = lodgingForFolio(db, folio);
  for (const day of nightDates(folio.joined_on ?? folio.check_in, folio.check_out)) {
    const nightlyCents = overrides[day] ?? folio.nightly_cents;
    const { added, total } = lodging(day, nightlyCents);
    if (nightlyCents === null && !folio.joined_on && !added.length) continue;
    rows.push({
        service_id: null,
        lodging_day: day,
        day,
        service: "Hospedaje",
        detail: folio.joined_on ? "Huésped incorporado" : added.length ? `1 noche · incluye ${added.length} adicional(es)`
          : overrides[day] === undefined ? "1 noche" : "Tarifa específica",
        total_cents: total,
        base_total_cents: total,
        author: null,
    });
  }
  const payments = db
    .prepare(
      `SELECT p.id,p.lodging_day,p.service_id,p.day,p.amount_cents,p.retained_cents,p.charge_adjustment_cents,p.method,p.voided,p.surcharge_cents,p.group_id,
        CASE WHEN u.role='superadmin' AND NOT ? THEN 'Atatau' ELSE u.name END AS author
      FROM folio_payment_balances p
    JOIN users u ON u.id=p.user_id WHERE p.folio_id=? ORDER BY p.id`,
    )
    .all(full, folio.id);
  const credits = new Map(db.prepare("SELECT day,amount_cents FROM folio_split_credit_net WHERE folio_id=?")
    .all(folio.id).map(({ day, amount_cents }) => [day, amount_cents]));
  return rows
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((row) => {
      const matching = payments.filter(
        (p) =>
          p.lodging_day === row.lodging_day && p.service_id === row.service_id,
      );
      const splitCredit = credits.get(row.lodging_day) ?? 0;
      const paid = matching.reduce(
        (sum, p) => sum + (p.voided ? 0 : p.retained_cents),
        splitCredit,
      );
      const adjustment = matching.reduce((sum, p) => sum + (p.voided ? 0 : p.charge_adjustment_cents), 0);
      return {
        ...row,
        total_cents: row.total_cents + adjustment,
        payments: matching,
        paid_cents: paid,
        split_credit_cents: splitCredit,
        camilo_cents: matching.reduce((sum, p) => sum + (!p.voided && p.method === "A/C CAMILO" ? p.retained_cents : 0), 0),
        balance_cents: row.total_cents + adjustment - paid,
      };
    });
}

export function lodgingForSplit(db, folioId, day) {
  const transferSources = db.prepare(`
    SELECT day,id,SUM(amount) AS retained_cents FROM (
      SELECT p.lodging_day AS day,p.id,p.retained_cents AS amount FROM folio_payment_balances p
      WHERE p.folio_id=:folio AND p.voided=0 AND p.method<>'A/C CAMILO' AND p.lodging_day>=:day
      UNION ALL
      SELECT target_day,source_payment_id,amount_cents FROM folio_split_credits
      WHERE target_folio_id=:folio AND target_day>=:day
      UNION ALL
      SELECT source_day,source_payment_id,-amount_cents FROM folio_split_credits
      WHERE source_folio_id=:folio AND source_day>=:day
    ) GROUP BY day,id HAVING SUM(amount)>0 ORDER BY day,id
  `).all({ folio: folioId, day });
  return entries(db, findFolio(db, folioId))
    .filter((row) => row.lodging_day && row.day >= day)
    .map(({ day, base_total_cents, total_cents, paid_cents }) =>
      ({ day, adjustment_cents: total_cents - base_total_cents, paid_cents,
        available: transferSources.filter((payment) => payment.day === day) }));
}

export function applyLodgingSplit(db, sourceId, targetId, day, end, remainingRate, targetRate, credit, nights) {
  const minimums = nights.map((night) => Math.max(0, night.paid_cents - (remainingRate + night.adjustment_cents)));
  const available = nights.map((night) => night.available.reduce((sum, payment) => sum + payment.retained_cents, 0));
  const minimum = minimums.reduce((sum, amount) => sum + amount, 0);
  const maximum = Math.min(available.reduce((sum, amount) => sum + amount, 0), [...nightDates(day, end)].length * targetRate);
  if (minimums.some((required, i) => required > available[i]))
    fail("La tarifa de origen dejaría abonos sin aplicar. Ajusta la tarifa o concilia esos abonos antes de separar.", 409);
  if (minimum > maximum)
    fail("Las tarifas indicadas no permiten aplicar todo el abono existente. Revisa los importes de ambas hojas.", 409);
  if (credit < minimum || credit > maximum)
    fail(`El abono a trasladar debe estar entre Bs ${(minimum / 100).toFixed(2)} y Bs ${(maximum / 100).toFixed(2)} para cubrir las hojas sin duplicar ni dejar abonos sin aplicar.`, 409);
  if (nights.some((night) => remainingRate + night.adjustment_cents < 0))
    fail("La tarifa de origen es menor que un ajuste previo de hospedaje.", 409);
  const update = db.prepare(`INSERT INTO reservation_night_rates(reservation_id,day,nightly_cents) VALUES(?,?,?)
    ON CONFLICT(reservation_id,day) DO UPDATE SET nightly_cents=excluded.nightly_cents,from_total=0`);
  const targets = [...nightDates(day, end)].map((day) => ({ day, remaining: targetRate }));
  const sourceFolio = db.prepare("SELECT id FROM folios WHERE reservation_id=? AND guest_id IS NULL").get(sourceId).id;
  const insert = db.prepare(`INSERT INTO folio_split_credits(source_payment_id,source_folio_id,source_day,target_folio_id,target_day,amount_cents)
    VALUES(?,?,?,?,?,?) ON CONFLICT(source_payment_id,source_folio_id,source_day,target_folio_id,target_day)
    DO UPDATE SET amount_cents=amount_cents+excluded.amount_cents`);
  let extra = credit - minimum;
  let targetIndex = 0;
  for (const [i, night] of nights.entries()) {
    const optional = Math.min(extra, available[i] - minimums[i]);
    extra -= optional;
    let take = minimums[i] + optional;
    for (const payment of night.available) {
      if (take === 0) break;
      let applied = Math.min(take, payment.retained_cents);
      take -= applied;
      while (applied > 0) {
        const target = targets[targetIndex];
        const amount = Math.min(applied, target.remaining);
        insert.run(payment.id, sourceFolio, night.day, targetId, target.day, amount);
        applied -= amount;
        target.remaining -= amount;
        if (target.remaining === 0) targetIndex++;
      }
    }
  }
  for (const target of targets) update.run(sourceId, target.day, remainingRate);
}

export function createRoomFolios(db, reservationId, rates, user) {
  const insert = db.prepare(`INSERT INTO folios(reservation_id,assigned_room_id,room_nightly_cents,title)
    SELECT ?,id,?,name FROM rooms WHERE id=? RETURNING *`);
  for (const [roomId, nightlyCents] of rates) {
    const folio = insert.get(reservationId, nightlyCents, roomId);
    audit(db, user, "create", "folio", folio.id, null, folio);
  }
}

export function ensureReservationFolios(db, reservationId, mode, sharedTitle, user) {
  if (mode === "shared") {
    if (db.prepare("SELECT 1 FROM folios WHERE reservation_id=? LIMIT 1").get(reservationId)) return;
    db.prepare("INSERT INTO folios(reservation_id,guest_id,title) VALUES(?,NULL,?)")
      .run(reservationId, sharedTitle);
    const folio = db.prepare("SELECT * FROM folios WHERE reservation_id=?").get(reservationId);
    audit(db, user, "create", "folio", folio.id, null, folio);
  } else {
    const created = db.prepare(`INSERT INTO folios(reservation_id,guest_id,title)
      SELECT g.reservation_id,g.id,g.name FROM guests g WHERE g.reservation_id=?
        AND NOT EXISTS (SELECT 1 FROM folios f WHERE f.guest_id=g.id) ORDER BY g.id RETURNING *`).all(reservationId);
    for (const folio of created) audit(db, user, "create", "folio", folio.id, null, folio);
  }
}

export function setNightlyRates(db, reservation, start, end, rate) {
  const folios = db.prepare(`${folioQuery} WHERE f.reservation_id=?`).all(reservation.id);
  const update = db.prepare(`INSERT INTO reservation_night_rates(reservation_id,day,nightly_cents) VALUES(?,?,?)
    ON CONFLICT(reservation_id,day) DO UPDATE SET nightly_cents=excluded.nightly_cents,from_total=0`);
  const extras = db.prepare("SELECT joined_on,nightly_cents FROM guests WHERE reservation_id=? AND joined_on IS NOT NULL")
    .all(reservation.id);
  const paid = folios.flatMap((folio) => {
    if (folio.joined_on) return [];
    const lodging = lodgingForFolio(db, folio);
    return entries(db, folio).filter((row) => row.lodging_day && row.paid_cents > 0).map((row) => ({ lodging, row }));
  });
  for (const day of nightDates(start, end)) {
    const extra = extras.reduce((sum, guest) => sum + (guest.joined_on <= day ? guest.nightly_cents : 0), 0);
    if (rate + extra > MAX_NIGHTLY_CENTS) fail("El total por noche supera el importe permitido.");
    if (paid.some(({ lodging, row }) => row.lodging_day === day &&
        row.paid_cents > lodging(day, rate).total + row.total_cents - row.base_total_cents))
      fail(`La tarifa del ${day} quedaría por debajo de lo abonado. Registra primero el reembolso correspondiente.`, 409);
    update.run(reservation.id, day, rate);
  }
}

export function recordStayPayment(db, reservationId, body, user, expectedBalance = null, folioIds = null) {
  const details = paymentDetails(body);
  const requestedAmount = integer(body.amount_cents, "Importe", 1, MAX_STAY_CENTS);
  const folios = db.prepare(`${folioQuery} WHERE f.reservation_id=? ORDER BY f.id`).all(reservationId)
    .filter((folio) => folioIds === null || folioIds.includes(folio.id));
  if (folios.length > 1 && folios.some((folio) => folio.assigned_room_id !== null))
    fail("Selecciona la hoja de la habitación para registrar su pago.", 409);
  const nights = folios.flatMap((folio) => entries(db, folio)
    .filter((row) => row.lodging_day && row.balance_cents > 0)
    .map((row) => ({ folioId: folio.id, row })));
  nights.sort((a, b) => a.row.day.localeCompare(b.row.day));
  const balance = nights.reduce((sum, { row }) => sum + row.balance_cents, 0);
  if (expectedBalance !== null && expectedBalance !== balance)
    fail("El saldo del hospedaje cambió. Revisa la reserva antes de registrar el cobro.", 409);
  if (requestedAmount > balance) fail("El abono supera el saldo del hospedaje.", 409);
  if (body.full_stay === true && requestedAmount !== balance)
    fail("El pago completo debe cubrir todo el saldo de hospedaje.", 409);
  const { receipt, adjustment, amount, surcharge } = paymentAmounts(db, body, requestedAmount, balance);

  // Cada aplicación debe ser positiva. Si un saldo es muy pequeño, repartir el ajuste.
  let pendingAdjustment = adjustment;
  for (const night of nights) {
    if (!pendingAdjustment) break;
    const due = night.row.balance_cents;
    const part = Math.max(1 - due, Math.min(pendingAdjustment, MAX_NIGHTLY_CENTS - due));
    night.adjustment = part;
    pendingAdjustment -= part;
  }
  if (pendingAdjustment) fail("No se puede repartir el redondeo entre estas noches. Usa el importe exacto.");
  const turnId = turnFor(db, user);
  let groupId = null;
  let remaining = amount;
  for (const night of nights) {
    const { folioId, row } = night;
    if (!remaining) break;
    const nightAdjustment = night.adjustment ?? 0;
    const applied = Math.min(remaining, row.balance_cents + nightAdjustment);
    const id = insertPayment(db, user, folioId, row, details, applied,
      groupId === null ? surcharge : 0, groupId, turnId, nightAdjustment);
    if (groupId === null) {
      groupId = id;
      db.prepare("UPDATE folio_payments SET group_id=? WHERE id=?").run(id, id);
    }
    remaining -= applied;
  }
  recordForeign(db, groupId, body, amount, turnId, receipt);
  audit(db, user, "create_stay_payment", "folio_payment", groupId, null, paymentSnapshot(db, groupId, true));
  return groupId;
}

function stayPayments(db, folioId, full) {
  return db.prepare(`SELECT p.group_id AS id,leader.day,leader.method,leader.voided,
      SUM(p.amount_cents) AS folio_cents,
      (SELECT SUM(amount_cents) FROM folio_payments WHERE group_id=p.group_id) AS amount_cents,
      (SELECT SUM(retained_cents) FROM folio_payment_balances WHERE group_id=p.group_id) AS retained_cents,
      leader.surcharge_cents,
      (SELECT SUM(charge_adjustment_cents) FROM folio_payments WHERE group_id=p.group_id) AS charge_adjustment_cents,
      CASE WHEN u.role='superadmin' AND NOT ? THEN 'Atatau' ELSE u.name END AS author
    FROM folio_payments p JOIN folio_payments leader ON leader.id=p.group_id
    JOIN users u ON u.id=leader.user_id WHERE p.folio_id=?
    GROUP BY p.group_id ORDER BY leader.day DESC,p.group_id DESC`).all(full, folioId);
}

function activePayment(db, folioId, id, group) {
  const payment = db.prepare(`SELECT * FROM folio_payments WHERE folio_id=? AND voided=0
    AND CASE WHEN ? THEN group_id=? ELSE id=? AND group_id IS NULL END LIMIT 1`)
    .get(folioId, group ? 1 : 0, id, id);
  if (!payment) fail("Abono activo inexistente.", 404);
  return payment;
}

function activeService(db, folioId, id, expected) {
  const service = db.prepare("SELECT * FROM folio_services WHERE id=? AND folio_id=? AND voided=0").get(id, folioId);
  if (!service) fail("Cargo vigente inexistente.", 404);
  if (expected !== undefined && ["day", "service", "detail", "total_cents"].some((key) => expected?.[key] !== service[key]))
    fail("El servicio cambió. Vuelve a abrir la hoja para revisar el cargo actual.", 409);
  return service;
}

function serviceFields(body) {
  return {
    day: date(body.day), service: text(body.service, "Servicio", 80), detail: text(body.detail, "Detalle", 500),
    total_cents: integer(body.total_cents, "Total", 1, MAX_NIGHTLY_CENTS),
  };
}

export function folioModule(db) {
  const router = Router();
  router.post("/:id/services/:serviceId/void", (req, res) => {
    transaction(db, () => {
      const folio = findFolio(db, integer(Number(req.params.id), "Hoja"));
      const id = integer(Number(req.params.serviceId), "Cargo");
      const reason = text(req.body.reason, "Motivo", 160);
      const before = activeService(db, folio.id, id, req.body.expected);
      const movement = db.prepare("SELECT * FROM pop_movements WHERE folio_service_id=?").get(id);
      if (db.prepare("SELECT 1 FROM folio_payment_balances WHERE service_id=? AND voided=0 AND retained_cents>0").get(id))
        fail("Este cargo tiene abonos. Reembolsa el dinero recibido o anula el abono si se registró por error.", 409);
      db.prepare("UPDATE folio_services SET voided=1 WHERE id=?").run(id);
      if (!movement) {
        audit(db, req.user, "void", "folio_service", id, before, { ...before, voided: 1, reason });
        return;
      }
      const product = db.prepare("SELECT stock FROM pop_products WHERE id=?").get(movement.product_id);
      if (product.stock + movement.quantity > 1_000_000) fail("La devolución supera el límite de stock.", 409);
      db.prepare("UPDATE pop_products SET stock=stock+? WHERE id=?").run(movement.quantity, movement.product_id);
      const restored = Number(db.prepare(`INSERT INTO pop_movements(product_id,day,kind,quantity,detail,user_id)
        VALUES(?,?,'in',?,?,?)`).run(movement.product_id, localDay(), movement.quantity,
          `Anulación de consumo #${id} · ${reason}`, req.user.id).lastInsertRowid);
      audit(db, req.user, "void", "folio_service", id, before, { ...before, voided: 1, reason, stock_movement_id: restored });
      audit(db, req.user, "create", "pop_movement", restored, { stock: product.stock },
        { stock: product.stock + movement.quantity, service_id: id, reason });
    });
    res.json({ ok: true });
  });
  router.patch("/:id/lodging-rate", (req, res) => {
    transaction(db, () => {
      const folio = findFolio(db, integer(Number(req.params.id), "Hoja"));
      if (folio.status === "cancelled" || folio.joined_on) fail("Selecciona una hoja principal vigente.", 409);
      const start = date(req.body.start);
      const end = date(req.body.end);
      if (start < folio.check_in || end > folio.check_out || end <= start)
        fail("Elige un rango de noches dentro de la estadía.");
      const rate = integer(req.body.nightly_cents, "Tarifa por noche", 0, MAX_NIGHTLY_CENTS);
      const before = nightRates(db, folio.reservation_id);
      const expected = req.body.expected_rates;
      if (!expected || typeof expected !== "object" || Array.isArray(expected) ||
          Object.keys(before).length !== Object.keys(expected).length ||
          Object.entries(before).some(([day, value]) => expected[day] !== value) || folio.nightly_cents !== req.body.expected_base)
        fail("Las tarifas cambiaron. Vuelve a abrir la hoja.", 409);
      setNightlyRates(db, { ...folio, id: folio.reservation_id }, start, end, rate);
      audit(db, req.user, "lodging_rate", "reservation", folio.reservation_id,
        { night_rates: before }, { night_rates: nightRates(db, folio.reservation_id) });
    });
    res.json({ ok: true });
  });
  router.get("/", (req, res) => {
    const rows = db.prepare(`
      SELECT listed.*,room.id AS room_id,room.name AS room_name,room.type AS room_type,
        (SELECT json_group_array(DISTINCT substr(s.day,1,7)) FROM folio_services s
          WHERE s.folio_id=listed.id AND s.voided=0) AS service_months,
        (SELECT json_group_array(DISTINCT substr(movement.day,1,7)) FROM (
          SELECT p.day FROM folio_payments p JOIN folios sibling ON sibling.id=p.folio_id
            WHERE sibling.reservation_id=listed.reservation_id
          UNION ALL
          SELECT r.day FROM folio_refunds r JOIN folio_payments p ON p.id=r.payment_id
            JOIN folios sibling ON sibling.id=p.folio_id WHERE sibling.reservation_id=listed.reservation_id
        ) movement) AS paid_months
      FROM (${folioQuery}) listed
      LEFT JOIN rooms room ON room.id=COALESCE(listed.assigned_room_id,(
        SELECT u.room_id FROM units u WHERE u.id=COALESCE(listed.extra_unit_id,
          (SELECT sp.unit_id FROM reservation_shared_room_owner sp WHERE sp.child_id=listed.reservation_id),
          (SELECT a.unit_id FROM allocations a WHERE a.reservation_id=listed.reservation_id LIMIT 1))
      ))
      WHERE listed.status<>'pending' OR EXISTS (
        SELECT 1 FROM allocations a WHERE a.reservation_id=listed.reservation_id AND a.pax IS NOT NULL
      ) OR EXISTS (
        SELECT 1 FROM folio_payments p JOIN folios sibling ON sibling.id=p.folio_id
        WHERE sibling.reservation_id=listed.reservation_id
      ) OR EXISTS (
        SELECT 1 FROM folio_services s JOIN folios sibling ON sibling.id=s.folio_id
        WHERE sibling.reservation_id=listed.reservation_id
      )
      ORDER BY listed.check_in DESC,listed.id DESC
    `).all();
    res.json(rows.map((row) => ({
      ...row, paid_months: JSON.parse(row.paid_months), service_months: JSON.parse(row.service_months),
    })));
  });
  router.get("/:id", (req, res) => {
    const folio = findFolio(db, integer(Number(req.params.id), "Hoja"));
    const full = canSeeSuperadmin(req.user);
    const rows = entries(db, folio, full).map((row) => ({
      ...row,
      stay_paid_cents: row.payments.reduce((sum, payment) =>
        payment.group_id !== null && !payment.voided ? sum + payment.retained_cents : sum, 0),
      cashiers: [...new Set(row.payments.filter((payment) => !payment.voided)
        .map((payment) => payment.author))],
      payments: row.payments.filter((payment) => payment.group_id === null),
    }));
    const refunds = db.prepare(`SELECT r.id,r.day,r.payment_id,r.amount_cents,r.reason,CASE WHEN r.cash_box IS NULL THEN p.method ELSE 'Efectivo' END AS method,
      SUM(a.amount_cents) AS folio_cents,
      CASE WHEN u.role='superadmin' AND NOT ? THEN 'Atatau' ELSE u.name END AS author
      FROM folio_refunds r JOIN folio_refund_allocations a ON a.refund_id=r.id
      JOIN folio_payments applied ON applied.id=a.payment_id JOIN folio_payments p ON p.id=r.payment_id
      JOIN users u ON u.id=r.user_id WHERE applied.folio_id=? GROUP BY r.id ORDER BY r.id DESC`).all(full, folio.id);
    res.json({ ...folio, entries: rows, stay_payments: stayPayments(db, folio.id, full), refunds });
  });
  router.post("/:id/stay-payments", (req, res) => {
    const id = transaction(db, () => {
      const folio = findFolio(db, integer(Number(req.params.id), "Hoja"));
      const scope = choice(req.body.scope ?? (folio.assigned_room_id === null ? "reservation" : "folio"), ["folio", "reservation"], "Alcance del cobro");
      if (folio.status === "cancelled" || (scope === "reservation" && !db.prepare(
        "SELECT 1 FROM allocations WHERE reservation_id=? AND pax IS NOT NULL LIMIT 1",
      ).get(folio.reservation_id))) fail("Elige una hoja vigente para cobrar el hospedaje.", 409);
      const expected = integer(req.body.expected_balance_cents, "Saldo esperado", 1, MAX_STAY_CENTS);
      return recordStayPayment(db, folio.reservation_id, req.body, req.user, expected,
        scope === "folio" ? [folio.id] : null);
    });
    res.status(201).json({ id });
  });
  router.post("/:id/services", (req, res) => {
    const fields = serviceFields(req.body);
    const id = transaction(db, () => {
      const folio = findFolio(db, integer(Number(req.params.id), "Hoja"));
      if (folio.status === "cancelled") fail("La reserva está cancelada.", 409);
      const id = Number(
        db
          .prepare(
            `INSERT INTO folio_services(folio_id,day,service,detail,total_cents,user_id)
        VALUES(?,?,?,?,?,?)`,
          )
          .run(folio.id, fields.day, fields.service, fields.detail, fields.total_cents, req.user.id)
          .lastInsertRowid,
      );
      audit(db, req.user, "create", "folio_service", id, null, {
        folio_id: folio.id, ...fields,
      });
      return id;
    });
    res.status(201).json({ id });
  });
  router.patch("/:id/services/:serviceId", (req, res) => {
    transaction(db, () => {
      const folio = findFolio(db, integer(Number(req.params.id), "Hoja"));
      if (folio.status === "cancelled") fail("La reserva está cancelada.", 409);
      const id = integer(Number(req.params.serviceId), "Servicio");
      const before = activeService(db, folio.id, id, req.body.expected ?? null);
      if (db.prepare("SELECT 1 FROM pop_movements WHERE folio_service_id=?").get(id))
        fail("Para corregir una venta del Pub, elimina el consumo y registra la venta correcta.", 409);
      const fields = serviceFields(req.body);
      const { paid, adjustment } = db.prepare(`SELECT COALESCE(SUM(retained_cents),0) AS paid,
        COALESCE(SUM(charge_adjustment_cents),0) AS adjustment FROM folio_payment_balances
        WHERE service_id=? AND voided=0`).get(id);
      if (fields.total_cents + adjustment < paid)
        fail("El nuevo total quedaría por debajo de lo abonado. Revisa los abonos del servicio.", 409);
      db.prepare("UPDATE folio_services SET day=?,service=?,detail=?,total_cents=? WHERE id=?")
        .run(fields.day, fields.service, fields.detail, fields.total_cents, id);
      audit(db, req.user, "update", "folio_service", id, before, { ...before, ...fields });
    });
    res.json({ ok: true });
  });
  router.post("/:id/payments", (req, res) => {
    const folioId = integer(Number(req.params.id), "Hoja");
    const serviceId =
      req.body.service_id == null
        ? null
        : integer(req.body.service_id, "Servicio");
    const lodgingDay =
      req.body.lodging_day == null ? null : date(req.body.lodging_day);
    if ((serviceId === null) === (lodgingDay === null))
      fail("Selecciona un solo cargo.");
    const requestedAmount = integer(
      req.body.amount_cents,
      "Abono",
      1,
      MAX_NIGHTLY_CENTS,
    );
    const details = paymentDetails(req.body);
    const { method } = details;
    const receivedPayment = transaction(db, () => {
      const folio = findFolio(db, folioId);
      if (folio.status === "cancelled") fail("La reserva está cancelada.", 409);
      const row = entries(db, folio).find(
        (row) => row.service_id === serviceId && row.lodging_day === lodgingDay,
      );
      if (!row) fail("Cargo inexistente.", 404);
      if (requestedAmount > row.balance_cents)
        fail("El abono supera el saldo del cargo.", 409);
      const { receipt, adjustment, amount, surcharge } = paymentAmounts(db, req.body, requestedAmount, row.balance_cents);
      const turnId = turnFor(db, req.user);
      const id = insertPayment(db, req.user, folio.id, row, details, amount, surcharge, null, turnId, adjustment);
      recordForeign(db, id, req.body, amount, turnId, receipt);
      audit(db, req.user, "create", "folio_payment", id, null, paymentSnapshot(db, id));
      const received = method === "A/C CAMILO" ? 0 : amount;
      return { id, cash_cents: received, surcharge_cents: surcharge, collected_cents: received + surcharge };
    });
    res.status(201).json(receivedPayment);
  });
  function voidPayment(req, res, group) {
    const folioId = integer(Number(req.params.id), "Hoja");
    const paymentId = integer(Number(req.params.paymentId), "Abono");
    transaction(db, () => {
      activePayment(db, folioId, paymentId, group);
      checkSplitCredit(paymentId, group);
      checkRefunds(paymentId);
      const before = paymentSnapshot(db, paymentId, group);
      db.prepare(group
        ? "UPDATE folio_payments SET voided=1 WHERE group_id=?"
        : "UPDATE folio_payments SET voided=1 WHERE id=?").run(paymentId);
      audit(db, req.user, "void", "folio_payment", paymentId, before, paymentSnapshot(db, paymentId, group));
    });
    res.json({ ok: true });
  }
  function editPayment(req, res, group) {
    const folioId = integer(Number(req.params.id), "Hoja");
    const paymentId = integer(Number(req.params.paymentId), "Abono");
    const id = transaction(db, () => {
      const payment = activePayment(db, folioId, paymentId, group);
      checkSplitCredit(paymentId, group);
      checkRefunds(paymentId);
      const before = paymentSnapshot(db, paymentId, group);
      if (before.charge_adjustment_cents) fail("Para corregir este cobro con un cargo redondeado, anúlalo y vuelve a registrarlo.", 409);
      const details = paymentDetails(req.body);
      const requestedAmount = integer(req.body.amount_cents, "Abono", 1, group ? MAX_STAY_CENTS : MAX_NIGHTLY_CENTS);
      if (req.body.expected_method !== undefined && req.body.expected_method !== before.method)
        fail("El medio de pago cambió. Vuelve a abrir la hoja antes de corregirlo.", 409);
      if ((req.body.charge_rounding ?? "exact") === "exact" &&
          !foreignPaymentMethods.includes(before.method) && !foreignPaymentMethods.includes(details.method) &&
          details.day === before.day && requestedAmount === before.amount_cents) {
        if (details.method === before.method && req.body.card_rounding === undefined) return paymentId;
        const surcharge = cardSurcharge(requestedAmount, details.method, req.body.card_rounding);
        if (details.method === before.method && surcharge === before.surcharge_cents) return paymentId;
        if (details.method === "A/C CAMILO" && !payment.lodging_day) fail("A/C CAMILO solo cubre hospedaje.");
        if (group) db.prepare("UPDATE folio_payments SET method=? WHERE group_id=?").run(details.method, paymentId);
        db.prepare("UPDATE folio_payments SET method=?,surcharge_cents=? WHERE id=?")
          .run(details.method, surcharge, paymentId);
        audit(db, req.user, "replace", "folio_payment", paymentId, before, paymentSnapshot(db, paymentId, group));
        return paymentId;
      }
      const folio = findFolio(db, folioId);
      db.prepare(group
        ? "UPDATE folio_payments SET voided=1 WHERE group_id=?"
        : "UPDATE folio_payments SET voided=1 WHERE id=?").run(paymentId);
      if (group) {
        const replacement = recordStayPayment(db, folio.reservation_id, req.body, req.user, null,
          before.applications.map((item) => item.folio_id));
        audit(db, req.user, "replace", "folio_payment", paymentId, before, paymentSnapshot(db, replacement, true));
        return replacement;
      }
      const row = entries(db, folio).find((row) =>
        row.service_id === payment.service_id && row.lodging_day === payment.lodging_day);
      if (!row || requestedAmount > row.balance_cents) fail("El abono supera el saldo del cargo.", 409);
      const { receipt, adjustment, amount, surcharge } = paymentAmounts(db, req.body, requestedAmount, row.balance_cents);
      const replacement = insertPayment(db, req.user, folioId, row, details, amount,
        amount === payment.amount_cents && details.method === payment.method && req.body.card_rounding === undefined
          ? payment.surcharge_cents
          : surcharge, null, turnFor(db, req.user), adjustment);
      recordForeign(db, replacement, req.body, amount, turnFor(db, req.user), receipt);
      const after = paymentSnapshot(db, replacement);
      audit(db, req.user, "create", "folio_payment", replacement, null, after);
      audit(db, req.user, "replace", "folio_payment", paymentId, before, after);
      return replacement;
    });
    res.json({ id });
  }
  function checkRefunds(paymentId) {
    if (db.prepare("SELECT 1 FROM folio_refunds WHERE payment_id=? LIMIT 1").get(paymentId))
      fail("El cobro ya tiene reembolsos registrados.", 409);
  }
  function checkSplitCredit(paymentId, group) {
    if (db.prepare(`SELECT 1 FROM folio_split_credits c JOIN folio_payments p ON p.id=c.source_payment_id
      WHERE p.${group ? "group_id" : "id"}=? LIMIT 1`).get(paymentId))
      fail("Este cobro tiene un abono aplicado a una hoja vinculada. Su conciliación requiere revisar ambas hojas.", 409);
  }
  function refundPayment(req, res, group) {
    const folioId = integer(Number(req.params.id), "Hoja");
    const paymentId = integer(Number(req.params.paymentId), "Abono");
    const amount = integer(req.body.amount_cents, "Reembolso", 1, MAX_STAY_CENTS);
    const reason = text(req.body.reason, "Motivo", 160);
    const id = transaction(db, () => {
      const payment = activePayment(db, folioId, paymentId, group);
      if (payment.method === "A/C CAMILO")
        fail("Este importe está a cargo de Camilo y no se recibió en caja. Corrige el registro o solicita su anulación.", 409);
      const payments = db.prepare(`SELECT p.id,p.retained_cents-COALESCE((
        SELECT SUM(c.amount_cents) FROM folio_split_credits c WHERE c.source_payment_id=p.id AND c.source_folio_id=p.folio_id),0) AS refundable
        FROM folio_payment_balances p WHERE p.${group ? "group_id" : "id"}=? AND p.voided=0 ORDER BY p.id DESC`)
        .all(paymentId).filter((item) => item.refundable > 0);
      const available = payments.reduce((sum, item) => sum + item.refundable, 0);
      if (amount > available) fail("El reembolso supera lo que queda del cobro.", 409);
      const day = localDay();
      const turnId = turnFor(db, req.user);
      const box = foreignPaymentMethods.includes(payment.method) ? changeBox(db, turnId, amount) : null;
      const refundId = Number(db.prepare(`INSERT INTO folio_refunds(payment_id,user_id,turn_id,day,amount_cents,reason,cash_box)
        VALUES(?,?,?,?,?,?,?)`).run(paymentId, req.user.id, turnId, day, amount, reason, box).lastInsertRowid);
      const insert = db.prepare("INSERT INTO folio_refund_allocations(refund_id,payment_id,amount_cents) VALUES(?,?,?)");
      let remaining = amount;
      for (const item of payments) {
        const applied = Math.min(remaining, item.refundable);
        insert.run(refundId, item.id, applied);
        remaining -= applied;
        if (!remaining) break;
      }
      audit(db, req.user, "refund", "folio_refund", refundId, null,
        { payment_id: paymentId, amount_cents: amount, reason, day, cash_box: box });
      return refundId;
    });
    res.status(201).json({ id });
  }
  router.post("/:id/payments/:paymentId/void", (req, res) => voidPayment(req, res, false));
  router.post("/:id/stay-payments/:paymentId/void", (req, res) => voidPayment(req, res, true));
  router.patch("/:id/payments/:paymentId", (req, res) => editPayment(req, res, false));
  router.patch("/:id/stay-payments/:paymentId", (req, res) => editPayment(req, res, true));
  router.post("/:id/payments/:paymentId/refunds", (req, res) => refundPayment(req, res, false));
  router.post("/:id/stay-payments/:paymentId/refunds", (req, res) => refundPayment(req, res, true));
  return router;
}
