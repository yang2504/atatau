import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";
import { listReservations, saveReservation } from "../src/modules/reservations.js";

test("cambiar camas tras la primera noche respeta la ocupación, las incorporaciones y la hoja", () => {
  const db = openDatabase(":memory:");
  try {
    db.exec(`INSERT INTO users(id,name,username,password_hash,role) VALUES(1,'Recepción','recepcion','unused','receptionist');
      INSERT INTO rooms(id,name,type,capacity) VALUES(1,'Dormitorio','dorm',6),(2,'Privada','private',2);
      INSERT INTO units(id,room_id,label,capacity) VALUES(1,1,'Cama 1',1),(2,1,'Cama 2',1),(3,1,'Cama 3',1),
        (4,1,'Cama 4',1),(5,1,'Cama 5',1),(6,1,'Cama 6',1),(7,2,'Privada',2)`);
    const day = localDay();
    const offset = (n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
    const user = { id: 1, name: "Recepción" };
    const stay = { guest_name: "Grupo", pax: 2, check_in: offset(-1), check_out: offset(3), platform_id: 2,
      status: "in_house", folio_mode: "shared", nightly_cents: 20000,
      room_assignments: [{ room_id: 1, pax: 1, unit_ids: [1] }, { room_id: 2, pax: 1, unit_ids: [7] }] };
    const { id } = saveReservation(db, stay, user);
    const extra = Number(db.prepare("INSERT INTO guests(reservation_id,name,joined_on,unit_id,nightly_cents) VALUES(?,?,?,?,?)")
      .run(id, "Incorporada", day, 3, 5000).lastInsertRowid);
    const other = { ...stay, room_assignments: undefined, pax: 1, unit_ids: [2], status: "confirmed" };
    saveReservation(db, { ...other, check_out: day }, user);
    saveReservation(db, { ...other, unit_ids: [4], check_in: offset(2) }, user);
    const read = () => listReservations(db).find((r) => r.id === id);
    const before = read();
    const folios = () => db.prepare("SELECT id,title FROM folios WHERE reservation_id=?").all(id);
    const originalFolios = folios();
    const change = (from, to, slot = before.occupancy.find((s) => s.unit_id === from)?.slot) => ({ slot, from, to });
    const update = (changes, effective = day) => saveReservation(db, { ...stay, bed_change: { day: effective, changes } }, user, id);
    assert.throws(() => update([change(1, 2), change(3, 4)]), /ocupada/);
    assert.deepEqual(read().occupancy, before.occupancy);
    assert.throws(() => update([change(1, 3)]), /otro huésped/);
    assert.throws(() => update([change(1, 7)]), /mismo dormitorio/);
    assert.throws(() => update([change(1, 2)], offset(-1)), /noche vigente/);
    update([change(1, 2), change(3, 5)]);
    const after = read();
    assert.deepEqual(after.occupancy.filter((s) => s.original_unit_id === 1).map((s) => [s.unit_id,s.starts_on,s.ends_on]),
      [[1, offset(-1), day], [2, day, stay.check_out]]);
    assert.equal(after.occupancy.find((s) => s.guest_id === extra).unit_id, 5);
    assert.deepEqual(folios(), originalFolios);
    assert.equal(after.folio_balance_cents, before.folio_balance_cents);
    assert.throws(() => update([change(1, 6)]), /asignación de camas cambió/);
    update([change(2, 6, change(1, 2).slot)]);
    saveReservation(db, { ...other, unit_ids: [1], check_in: day }, user);
    assert.throws(() => saveReservation(db, { ...other, unit_ids: [6], check_in: day }, user), /ocup/);
    saveReservation(db, { ...stay, comments: "Cambio anotado" }, user, id);
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='change_bed' AND entity_id=?").get(id).n, 2);
  } finally { db.close(); }
});
