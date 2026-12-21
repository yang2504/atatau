import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";
import { listReservations, markNoShows, saveReservation } from "../src/modules/reservations.js";

test("un no show libera toda la reserva al terminar el día boliviano y conserva la hoja", () => {
  const db = openDatabase(":memory:");
  try {
    db.exec(`INSERT INTO users(id,name,username,password_hash,role) VALUES(1,'Recepción','recepcion','unused','receptionist');
      INSERT INTO rooms(id,name,type,capacity) VALUES(1,'Dormitorio A','dorm',3),(2,'Dormitorio B','dorm',3);
      INSERT INTO units(id,room_id,label,capacity) VALUES(1,1,'Cama 1',1),(2,2,'Cama 1',1),(3,1,'Cama 2',1),
        (4,1,'Cama 3',1),(5,2,'Cama 2',1),(6,2,'Cama 3',1)`);
    const user = { id: 1, name: "Recepción" };
    const base = { guest_name: "Prueba", pax: 1, check_in: "2090-07-01", check_out: "2090-07-05",
      platform_id: 2, status: "confirmed", folio_mode: "shared", nightly_cents: 10000 };
    const group = saveReservation(db, { ...base, pax: 2, room_assignments: [
      { room_id: 1, pax: 1, unit_ids: [1] }, { room_id: 2, pax: 1, unit_ids: [2] },
    ] }, user).id;
    const pending = saveReservation(db, { ...base, status: "pending", unit_ids: [3] }, user).id;
    const arrived = saveReservation(db, { ...base, status: "in_house", unit_ids: [4] }, user).id;
    const cancelled = saveReservation(db, { ...base, status: "cancelled", unit_ids: [5] }, user).id;
    const future = saveReservation(db, { ...base, check_in: "2090-07-02", unit_ids: [6] }, user).id;
    const folio = db.prepare("SELECT id FROM folios WHERE reservation_id=?").get(group);
    db.prepare(`INSERT INTO folio_payments(folio_id,lodging_day,day,amount_cents,method,user_id)
      VALUES(?,'2090-07-01','2090-06-30',1000,'QR',1)`).run(folio.id);
    assert.throws(() => saveReservation(db, { ...base, check_in: "2090-07-02", unit_ids: [1] }, user), /ocupa/);
    assert.equal(markNoShows(db, new Date("2090-07-02T03:59:59Z")), 0);
    assert.equal(markNoShows(db, new Date("2090-07-02T04:00:00Z")), 2);
    assert.equal(markNoShows(db, new Date("2090-07-02T04:01:00Z")), 0);
    const list = new Map(listReservations(db).map((reservation) => [reservation.id, reservation]));
    assert.equal(list.get(group).status, "no_show");
    assert.equal(list.get(group).no_show_at, "2090-07-02T04:00:00.000Z");
    assert.equal(list.get(group).room_assignments.length, 2);
    assert.equal(list.get(group).lodging_paid_cents, 1000);
    assert.equal(list.get(pending).status, "no_show");
    assert.equal(list.get(arrived).status, "in_house");
    assert.equal(list.get(cancelled).status, "cancelled");
    assert.equal(list.get(future).status, "confirmed");
    assert.throws(() => saveReservation(db, { status: "in_house" }, user, pending, false, true), /No show/);
    for (const unit of [1, 2])
      assert.ok(saveReservation(db, { ...base, check_in: "2090-07-02", unit_ids: [unit] }, user).id);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});

test("solo el superadministrador revierte un No show y conserva las hojas y sus abonos", async () => {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function post(path, body, cookie) {
    const response = await fetch(base + path, {
      method: "POST", headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json(),
      cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  try {
    const password = "clave-ficticia-qa";
    const owner = await post("/auth/setup", { name: "Titular", username: "titular", password });
    for (const role of ["admin", "receptionist"])
      assert.equal((await post("/users", { name: role, username: role, password, role }, owner.cookie)).status, 201);
    const dbUser = owner.body;
    db.exec(`INSERT INTO rooms(id,name,type,capacity) VALUES(1,'Privada A','private',2),(2,'Dormitorio B','dorm',3);
      INSERT INTO units(id,room_id,label,capacity) VALUES(1,1,'Privada',2),(2,2,'Cama 1',1),(3,2,'Cama 2',1)`);
    const day = localDay();
    const offset = (n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
    const stay = { guest_name: "Grupo QA", pax: 3, check_in: offset(-2), check_out: offset(2),
      platform_id: 2, status: "confirmed", folio_mode: "shared", nightly_cents: 15000,
      room_assignments: [{ room_id: 1, pax: 2, unit_ids: [1] }, { room_id: 2, pax: 1, unit_ids: [2] }],
      advance_payment: { amount_cents: 5000, expected_balance_cents: 60000, method: "QR" },
    };
    const { id } = saveReservation(db, stay, dbUser);
    assert.equal(markNoShows(db), 1);
    const path = `/reservations/${id}/reverse-no-show`;
    const noShow = listReservations(db).find((row) => row.id === id);
    const body = { expected_no_show_at: noShow.no_show_at };
    const payments = () => db.prepare("SELECT * FROM folio_payments ORDER BY id").all();
    const sheets = () => db.prepare("SELECT * FROM folios WHERE reservation_id=? ORDER BY id").all(id);
    const original = { sheets: sheets(), payments: payments() };
    for (const role of ["admin", "receptionist"]) {
      const login = await post("/auth/login", { username: role, password });
      assert.equal((await post(path, body, login.cookie)).status, 403);
    }
    const replacement = { guest_name: "Otra reserva", pax: 1, check_in: day, check_out: offset(1),
      platform_id: 2, status: "confirmed", folio_mode: "shared", nightly_cents: 9000, unit_ids: [2] };
    const replacementId = saveReservation(db, replacement, dbUser).id;
    assert.equal((await post(path, body, owner.cookie)).status, 409);
    assert.equal(listReservations(db).find((row) => row.id === id).status, "no_show");
    saveReservation(db, { ...replacement, status: "cancelled" }, dbUser, replacementId);
    assert.equal((await post(path, { expected_no_show_at: null }, owner.cookie)).status, 409);
    const reversal = await post(path, body, owner.cookie);
    assert.deepEqual(reversal.body, { id, status: "in_house" });
    const corrected = listReservations(db).find((row) => row.id === id);
    assert.equal(corrected.no_show_at, null);
    assert.equal(corrected.checked_in_by, dbUser.id);
    assert.equal(corrected.lodging_paid_cents, 5000);
    assert.equal(corrected.folio_balance_cents, noShow.folio_balance_cents);
    assert.deepEqual(corrected.occupancy, noShow.occupancy);
    assert.deepEqual(sheets(), original.sheets);
    assert.deepEqual(payments(), original.payments);
    assert.equal(markNoShows(db), 0);
    assert.equal((await post(path, body, owner.cookie)).status, 409);
    const audit = db.prepare("SELECT before_json FROM audit_log WHERE action='reverse_no_show' AND entity_id=?").get(id);
    assert.equal(JSON.parse(audit.before_json).no_show_at, noShow.no_show_at);

    const old = saveReservation(db, { ...replacement, status: "pending", check_in: offset(-5), check_out: offset(-3),
      unit_ids: [3] }, dbUser).id;
    assert.equal(markNoShows(db), 1);
    const oldNoShow = listReservations(db).find((row) => row.id === old);
    const history = await post(`/reservations/${old}/reverse-no-show`, { expected_no_show_at: oldNoShow.no_show_at }, owner.cookie);
    assert.deepEqual(history.body, { id: old, status: "checked_out" });
    assert.equal(listReservations(db).find((row) => row.id === old).checkout_scheduled_at, `${offset(-3)}T16:00:00.000Z`);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
