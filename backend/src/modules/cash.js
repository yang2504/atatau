import { Router } from "express";
import { localDay, paymentMethods, cardSurcharge } from "../core/charges.js";
import { transaction } from "../core/database.js";
import { audit, choice, date, fail, integer, text } from "../core/validation.js";
import { canSeeSuperadmin } from "./users.js";
import { currentTurn, turnFor } from "./shifts.js";

// Incluye los cuartos anteriores cuando hubo traslados, sin repetir camas.
const places = `SELECT group_concat(place, ' · ') FROM (
  SELECT DISTINCT rm.name || CASE WHEN rm.type='dorm' THEN ' / ' || un.label ELSE '' END AS place
  FROM reservation_occupancy oc JOIN units un ON un.id=oc.unit_id JOIN rooms rm ON rm.id=un.room_id
  WHERE oc.reservation_id=reservation.id ORDER BY rm.id,un.id
)`;
const ledgerRows = `WITH ledger AS (
  SELECT 'manual' AS source,id,day,kind,detail,base_cents,surcharge_cents,method,user_id,voided,cash_box,turn_id
  FROM cash_entries
  UNION ALL
  SELECT 'folio',p.id,p.day,'income',CASE WHEN m.id IS NULL THEN 'Hoja #' ELSE 'Consumo Pub · Hoja #' END || f.id || ' · ' || f.title,
    p.amount_cents,p.surcharge_cents,p.method,p.user_id,p.voided,CASE WHEN m.id IS NULL THEN 'petty' ELSE 'pub' END,p.turn_id
  FROM folio_payments p JOIN folios f ON f.id=p.folio_id
  LEFT JOIN pop_movements m ON m.folio_service_id=p.service_id
  WHERE p.group_id IS NULL
  UNION ALL
  SELECT 'stay',leader.id,leader.day,'income','Cobro de hospedaje · Reserva #' || f.reservation_id,
    (SELECT SUM(p.amount_cents) FROM folio_payments p WHERE p.group_id=leader.id),
    leader.surcharge_cents,leader.method,leader.user_id,leader.voided,'petty',leader.turn_id
  FROM folio_payments leader JOIN folios f ON f.id=leader.folio_id
  WHERE leader.group_id=leader.id
  UNION ALL
  SELECT 'refund',r.id,r.day,'expense','Reembolso · ' || r.reason,
    r.amount_cents,0,CASE WHEN r.cash_box IS NULL THEN p.method ELSE 'Efectivo' END,r.user_id,0,
    COALESCE(r.cash_box,CASE WHEN m.id IS NULL THEN 'petty' ELSE 'pub' END),r.turn_id
  FROM folio_refunds r JOIN folio_payments p ON p.id=r.payment_id
  LEFT JOIN pop_movements m ON m.folio_service_id=p.service_id
  UNION ALL
  SELECT 'change',p.id,p.day,'expense','Cambio en Bs · Cobro #' || p.id,d.change_cents,0,'Efectivo',
    p.user_id,p.voided,d.change_box,p.turn_id
  FROM foreign_receipts d JOIN folio_payments p ON p.id=d.payment_id WHERE d.change_cents>0
  UNION ALL
  SELECT 'fund',id,day,'income','Aporte a Caja Chica',amount_cents,0,'Efectivo',user_id,0,'reserve',NULL
  FROM change_fund_deposits
  UNION ALL
  SELECT 'pop',id,day,'income',detail,base_cents,surcharge_cents,method,user_id,0,'pub',turn_id
  FROM pop_movements WHERE kind='sale' AND folio_service_id IS NULL
)`;
const ledger = (where) => `${ledgerRows}
SELECT ledger.source,ledger.id,ledger.day,ledger.kind,ledger.detail,ledger.base_cents,
  ledger.surcharge_cents,ledger.method,ledger.voided,ledger.cash_box,
  reservation.id AS reservation_id,
  COALESCE((
      SELECT rm.name FROM reservation_shared_room_owner sp JOIN units u ON u.id=sp.unit_id
      JOIN rooms rm ON rm.id=u.room_id WHERE sp.child_id=reservation.id AND sp.starts_on<=ledger.day
  ),(${places.replace("WHERE oc.reservation_id=reservation.id",
    "WHERE oc.reservation_id=reservation.id AND (charged_folio.assigned_room_id IS NULL OR rm.id=charged_folio.assigned_room_id)")})) AS accommodation,
  d.foreign_cents,d.scaled_rate,d.converted_cents,d.agreed_cents,d.change_cents,d.change_box,
  ledger.base_cents AS cash_cents,
  CASE WHEN ledger.method='Efectivo' THEN ledger.base_cents ELSE 0 END AS physical_cents,
  (SELECT a.created_at FROM audit_log a WHERE a.entity_id=ledger.id AND a.entity=
    CASE ledger.source WHEN 'fund' THEN 'change_fund_deposit' WHEN 'manual' THEN 'cash_entry' WHEN 'pop' THEN 'pop_movement' WHEN 'refund' THEN 'folio_refund'
      ELSE 'folio_payment' END ORDER BY a.id LIMIT 1) AS recorded_at,
  CASE WHEN u.role='superadmin' AND NOT ? THEN 'Atatau' ELSE COALESCE(t.user_name,u.name) END AS author
FROM ledger LEFT JOIN foreign_receipts d ON ledger.source IN ('folio','stay','change') AND d.payment_id=ledger.id
JOIN users u ON u.id=ledger.user_id
LEFT JOIN cash_turns t ON t.id=ledger.turn_id
LEFT JOIN folio_payments charged_payment ON charged_payment.id=CASE
  WHEN ledger.source IN ('folio','stay','change') THEN ledger.id
  WHEN ledger.source='refund' THEN (SELECT payment_id FROM folio_refunds WHERE id=ledger.id) END
LEFT JOIN folios charged_folio ON charged_folio.id=charged_payment.folio_id
LEFT JOIN reservations reservation ON reservation.id=charged_folio.reservation_id
WHERE ledger.cash_box=? AND ledger.method<>'A/C CAMILO' AND ${where}
ORDER BY ledger.day DESC,recorded_at DESC,ledger.source,ledger.id DESC`;

const cashBox = (value) => choice(value ?? "petty", ["petty", "pub"], "Caja");

export function changeFunds(db, turnId, replacing = null) {
  return db.prepare(`${ledgerRows}
    SELECT COALESCE(SUM(CASE WHEN cash_box='petty' AND turn_id=? THEN signed END),0) AS petty,
      COALESCE(SUM(CASE WHEN cash_box='reserve' THEN signed END),0) AS reserve
    FROM (SELECT cash_box,turn_id,CASE kind WHEN 'income' THEN base_cents ELSE -base_cents END AS signed
      FROM ledger WHERE method='Efectivo' AND voided=0
      AND (? IS NULL OR source NOT IN ('folio','stay','change') OR id<>?))`).get(turnId, replacing, replacing);
}

export function changeBox(db, turnId, amount, selected) {
  if (!amount) return null;
  const balances = changeFunds(db, turnId);
  if (selected !== undefined) {
    const box = choice(selected, ["petty", "reserve"], "Caja para el vuelto");
    if (balances[box] < amount)
      fail("La caja elegida no tiene efectivo suficiente para el vuelto. Revisa el saldo y elige otra caja.", 409);
    return box;
  }
  if (balances.petty >= amount) return "petty";
  if (balances.reserve >= amount) return "reserve";
  fail("El efectivo del turno y el de Caja Chica son insuficientes para entregar el cambio.", 409);
}

export function cashModule(db, admin) {
  const router = Router();
  const fundOpened = db.prepare("SELECT 1 FROM change_fund_deposits LIMIT 1");
  function validateReserve(day, method) {
    if (method !== "Efectivo") fail("Caja Chica solo registra efectivo en bolivianos.");
    if (day > localDay()) fail("La fecha de Caja Chica no puede ser futura.");
  }
  function checkReserveBalance(delta) {
    if (delta < 0 && changeFunds(db, null).reserve + delta < 0)
      fail("Caja Chica no tiene efectivo suficiente para este movimiento.", 409);
  }
  router.get("/change-funds", (req, res) => {
    const replacing = req.query.replacing ? integer(Number(req.query.replacing), "Abono") : null;
    res.json(changeFunds(db, currentTurn(db, req.user)?.id ?? null, replacing));
  });
  router.get("/change-fund", (req, res) => {
    res.json({ balance_cents: changeFunds(db, null).reserve, initialized: Boolean(fundOpened.get()),
      entries: db.prepare(ledger("1=1")).all(canSeeSuperadmin(req.user), "reserve") });
  });
  router.post("/change-fund", (req, res) => {
    if (!canSeeSuperadmin(req.user)) fail("Solo el superadministrador puede aportar a Caja Chica.", 403);
    const amount = integer(req.body.amount_cents, "Aporte", 1, 100_000_000);
    const id = transaction(db, () => {
      const day = localDay();
      const id = Number(db.prepare("INSERT INTO change_fund_deposits(day,amount_cents,user_id) VALUES(?,?,?)")
        .run(day, amount, req.user.id).lastInsertRowid);
      audit(db, req.user, "create", "change_fund_deposit", id, null, { day, amount_cents: amount });
      return id;
    });
    res.status(201).json({ id });
  });
  router.get("/camilo", (req, res) => {
    const month = req.query.month;
    if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) fail("Elige un mes válido.");
    date(month + "-01");
    const reservations = db.prepare(`SELECT r.id AS reservation_id,r.guest_name,r.check_in,r.check_out,
      (${places.replaceAll('reservation.id', 'r.id')}) AS accommodation,
      SUM(p.retained_cents) AS amount_cents FROM folio_payment_balances p
      JOIN folios f ON f.id=p.folio_id JOIN reservations r ON r.id=f.reservation_id
      WHERE p.method='A/C CAMILO' AND p.voided=0 AND p.day>=? AND p.day<? AND p.retained_cents>0
      GROUP BY r.id ORDER BY r.check_in,r.id`).all(month + "-01", month + "-32");
    res.json({ month, estimated_cents: reservations.reduce((sum, row) => sum + row.amount_cents, 0), reservations });
  });
  const list = db.prepare(ledger("ledger.day>=? AND ledger.day<?"));
  const pubLedger = db.prepare(ledger("1=1"));
  router.get("/pub", (req, res) => {
    res.json(pubLedger.all(canSeeSuperadmin(req.user), "pub"));
  });
  const pubSummary = db.prepare(`${ledgerRows}
    SELECT
      COALESCE(SUM(CASE WHEN method='Efectivo' THEN signed ELSE 0 END),0) AS cash_cents,
      COALESCE(SUM(CASE WHEN method NOT IN ('Efectivo','Dólares','Euros') THEN signed ELSE 0 END),0) AS transfer_cents,
      COALESCE(SUM(CASE WHEN movements.method='Dólares' THEN d.foreign_cents END),0) AS usd_cents, COALESCE(SUM(d.converted_cents),0) AS usd_value_cents
    FROM (
      SELECT id,method, CASE kind WHEN 'income' THEN base_cents ELSE -base_cents END AS signed
      FROM ledger WHERE cash_box='pub' AND voided=0 AND method<>'A/C CAMILO'
    ) movements LEFT JOIN foreign_receipts d ON movements.method IN ('Dólares','Euros') AND d.payment_id=movements.id`);
  router.get("/pub/summary", (req, res) => res.json(pubSummary.get()));
  const listTurn = db.prepare(ledger("ledger.turn_id=?"));
  const findEntry = db.prepare("SELECT id,day,kind,detail,base_cents,surcharge_cents,method,voided,cash_box,turn_id FROM cash_entries WHERE id=?");
  function period(req, res, start, end) {
    res.json(list.all(canSeeSuperadmin(req.user), cashBox(req.query.box), start, end));
  }
  router.get("/daily", (req, res) => {
    if (req.user.role === "receptionist") {
      const box = cashBox(req.query.box);
      const turn = currentTurn(db, req.user);
      return res.json(turn?.id ? listTurn.all(0, box, turn.id) : []);
    }
    const day = localDay();
    period(req, res, day, day + "T");
  });
  const turnColumns = `t.id,t.started_at,t.expires_at,
    COALESCE(t.closed_at, CASE WHEN t.expires_at<=? THEN t.expires_at END) AS ended_at,
    CASE WHEN u.role='superadmin' AND NOT ? THEN 'Atatau' ELSE t.user_name END AS author`;
  const turnDepartures = db.prepare(`SELECT d.reservation_id,r.guest_name,d.scheduled_at,d.recorded_at,
    d.recorded_by IS NULL AS automatic FROM reservation_departures d JOIN reservations r ON r.id=d.reservation_id
    WHERE d.turn_id=? AND d.reversed_at IS NULL ORDER BY d.scheduled_at,r.guest_name,d.id`);
  router.get("/turns", (req, res) => {
    const before = req.query.before === undefined ? Number.MAX_SAFE_INTEGER :
      integer(Number(req.query.before), "Turno", 1, Number.MAX_SAFE_INTEGER);
    res.json(db.prepare(`SELECT ${turnColumns},t.window_key FROM cash_turns t JOIN users u ON u.id=t.user_id
      WHERE t.id<? AND (? OR t.user_id=?) AND (
        EXISTS (SELECT 1 FROM cash_entries WHERE turn_id=t.id) OR
        EXISTS (SELECT 1 FROM folio_payments WHERE turn_id=t.id) OR
        EXISTS (SELECT 1 FROM pop_movements WHERE turn_id=t.id AND folio_service_id IS NULL) OR
        EXISTS (SELECT 1 FROM folio_refunds WHERE turn_id=t.id) OR
        EXISTS (SELECT 1 FROM reservation_departures WHERE turn_id=t.id AND reversed_at IS NULL)
      ) ORDER BY t.id DESC LIMIT 50`)
      .all(new Date().toISOString(), canSeeSuperadmin(req.user), before,
        Number(req.user.role !== "receptionist"), req.user.id));
  });
  router.get("/turns/:id", (req, res) => {
    const full = canSeeSuperadmin(req.user);
    const box = cashBox(req.query.box);
    if (req.params.id === "current") {
      const turn = currentTurn(db, req.user);
      return res.json(turn ? {
        id: turn.id, started_at: turn.started_at, expires_at: turn.expires_at,
        ended_at: null, author: turn.user_name, window_key: turn.window_key, refresh_at: turn.refresh_at ?? turn.expires_at,
        entries: turn.id ? listTurn.all(full, box, turn.id) : [],
        departures: box === "petty" && turn.id ? turnDepartures.all(turn.id) : [],
      } : { id: null, started_at: null, expires_at: null, ended_at: null, author: req.user.name, window_key: null,
        refresh_at: null, entries: [], departures: [] });
    }
    const id = integer(Number(req.params.id), "Turno", 1, Number.MAX_SAFE_INTEGER);
    const turn = db.prepare(`SELECT ${turnColumns},t.window_key FROM cash_turns t JOIN users u ON u.id=t.user_id
      WHERE t.id=? AND (? OR t.user_id=?)`)
      .get(new Date().toISOString(), full, id, Number(req.user.role !== "receptionist"), req.user.id);
    if (!turn) fail("Turno inexistente.", 404);
    res.json({ ...turn, entries: listTurn.all(full, box, id), departures: box === "petty" ? turnDepartures.all(id) : [] });
  });
  router.get("/monthly", admin, (req, res) => {
    const month = req.query.month;
    if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) fail("Elige un mes válido.");
    const start = date(month + "-01");
    period(req, res, start, month + "-32");
  });
  router.post("/", (req, res) => {
    const day = date(req.body.day);
    const kind = choice(req.body.kind, ["income", "expense"], "Movimiento");
    const box = req.body.cash_box === "reserve" ? "reserve" : cashBox(req.body.cash_box);
    if (req.user.role === "receptionist" && day !== localDay())
      fail("Recepción solo puede registrar movimientos del día.", 403);
    const detail = text(req.body.detail, "Concepto", 160);
    const base = integer(req.body.base_cents, "Importe", 1, 100_000_000);
    const method = choice(req.body.method, paymentMethods, "Medio de pago");
    const surcharge = kind === "income" ? cardSurcharge(base, method, req.body.card_rounding) : 0;
    const id = transaction(db, () => {
      if (box === "reserve") {
        if (!fundOpened.get()) fail("El superadministrador debe registrar primero el fondo inicial de Caja Chica.", 409);
        validateReserve(day, method);
        checkReserveBalance(kind === "income" ? base : -base);
      }
      const turnId = box === "reserve" ? null : turnFor(db, req.user);
      const result = db.prepare(`INSERT INTO cash_entries(day,kind,detail,base_cents,surcharge_cents,method,user_id,cash_box,turn_id)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(day, kind, detail, base, surcharge, method, req.user.id, box, turnId);
      const id = Number(result.lastInsertRowid);
      audit(db, req.user, "create", "cash_entry", id, null, findEntry.get(id));
      return id;
    });
    res.status(201).json({ id, cash_cents: base, surcharge_cents: surcharge, collected_cents: base + surcharge });
  });
  router.patch("/:id", (req, res) => {
    const id = integer(Number(req.params.id), "Movimiento");
    const day = date(req.body.day);
    const detail = text(req.body.detail, "Concepto", 160);
    const base = integer(req.body.base_cents, "Importe", 1, 100_000_000);
    const method = choice(req.body.method, paymentMethods, "Medio de pago");
    transaction(db, () => {
      const before = findEntry.get(id);
      if (!before || before.voided) fail("Movimiento activo inexistente.", 404);
      if (before.cash_box === "reserve") {
        validateReserve(day, method);
        checkReserveBalance(before.kind === "income" ? base - before.base_cents : before.base_cents - base);
      }
      const samePayment = base === before.base_cents && method === before.method;
      const surcharge = samePayment && req.body.card_rounding === undefined
        ? before.surcharge_cents : before.kind === "income" ? cardSurcharge(base, method, req.body.card_rounding) : 0;
      db.prepare("UPDATE cash_entries SET day=?,detail=?,base_cents=?,method=?,surcharge_cents=? WHERE id=?")
        .run(day, detail, base, method, surcharge, id);
      audit(db, req.user, "update", "cash_entry", id, before, findEntry.get(id));
    });
    res.json({ ok: true });
  });
  router.post("/:id/void", (req, res) => {
    const id = integer(Number(req.params.id), "Movimiento");
    transaction(db, () => {
      const before = findEntry.get(id);
      if (!before || before.voided) fail("Movimiento activo inexistente.", 404);
      if (before.cash_box === "reserve" && before.kind === "income") checkReserveBalance(-before.base_cents);
      db.prepare("UPDATE cash_entries SET voided=1 WHERE id=?").run(id);
      audit(db, req.user, "void", "cash_entry", id, before, findEntry.get(id));
    });
    res.json({ ok: true });
  });
  return router;
}
