import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../src/core/database.js";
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
