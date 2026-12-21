import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";

async function reception(run) {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  let cookie;
  async function send(path, body, method = body === undefined ? "GET" : "POST") {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: res.status, body: await res.json() };
  }
  try {
    const password = "clave-ficticia-parcial";
    await send("/auth/setup", { name: "Titular", username: "titular", password });
    await send("/users", { name: "Recepción", username: "recepcion", role: "receptionist", password });
    await send("/rooms", { name: "Dormitorio", type: "dorm", capacity: 4 });
    await send("/rooms", { name: "Privada", type: "private", capacity: 3 });
    await send("/auth/logout", {});
    await send("/auth/login", { username: "recepcion", password });
    const { body: [dorm, room] } = await send("/rooms");
    const day = localDay();
    const date = (n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
    const stay = { guest_name: "Grupo", pax: 4, check_in: date(-1), check_out: date(2), platform_id: 2,
      breakfast: 1, status: "in_house", folio_mode: "shared", nightly_cents: 20000, unit_ids: dorm.units.map((u) => u.id) };
    await run({ send, db, dorm, room, day, date, stay });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}

test("traslada a dos de cuatro, conserva noches y recibo y aplica el abono manual sin otro ingreso", () =>
  reception(async ({ send, db, dorm, room, day, date, stay }) => {
    const created = await send("/reservations", stay);
    assert.equal(created.status, 201, created.body.error);
    const source = created.body.id;
    const { body: [folio] } = await send("/folios");
    const sheetPath = `/folios/${folio.id}`;
    const paid = await send(sheetPath + "/stay-payments", { scope: "folio", day, method: "QR", amount_cents: 60000, expected_balance_cents: 60000 });
    assert.equal(paid.status, 201, paid.body.error);
    assert.equal((await send(sheetPath + "/services", { day, service: "Lavandería", detail: "Una bolsa", total_cents: 1000 })).status, 201);
    const path = `/reservations/${source}/partial-stay`;
    const plan = (await send(`${path}?day=${day}`)).body;
    assert.equal(plan.nights.reduce((sum, night) => sum + night.transferable_cents, 0), 40000);
    const args = { day, mode: "move", version: plan.version, guest_ids: plan.people.slice(2).map((guest) => guest.id),
      unit_ids: [room.units[0].id], holder: "Cuenta separada", source_nightly_cents: 10000, target_nightly_cents: 15000, credit_cents: 25000 };
    const cashBefore = (await send("/cash/daily")).body;
    const existing = { ...stay, guest_name: "Otro grupo", unit_ids: [room.units[0].id], pax: 1 };
    const conflict = await send("/reservations", existing);
    assert.equal(conflict.status, 201);
    assert.equal((await send(path, args)).status, 409);
    await send(`/reservations/${conflict.body.id}`, { ...existing, status: "cancelled" }, "PUT");
    assert.equal((await send(path, { ...args, credit_cents: 19000 })).status, 409);
    assert.equal((await send(path, { ...args, credit_cents: 31000 })).status, 409);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM reservation_splits").get().n, 0);
    const divided = await send(path, args);
    assert.equal(divided.status, 201, divided.body.error);
    assert.equal((await send(path, args)).status, 409);
    const target = divided.body.id;
    const reservations = new Map((await send("/reservations")).body.map((r) => [r.id, r]));
    const original = reservations.get(source), separate = reservations.get(target);
    assert.equal(original.pax, 4);
    assert.equal(separate.pax, 2);
    assert.deepEqual(original.occupancy.filter((s) => s.ends_on === day).map((s) => s.unit_id), dorm.units.slice(2).map((u) => u.id));
    assert.deepEqual(separate.occupancy.map((s) => [s.unit_id, s.starts_on]), [[room.units[0].id, day]]);
    assert.deepEqual([original.lodging_paid_cents, separate.lodging_paid_cents], [35000, 25000]);
    assert.deepEqual([original.folio_balance_cents, separate.folio_balance_cents], [6000, 5000]);
    assert.deepEqual((await send("/cash/daily")).body, cashBefore);
    const sourceRows = (await send(sheetPath)).body.entries.filter((entry) => entry.lodging_day);
    assert.deepEqual(sourceRows.map((entry) => entry.total_cents), [20000, 10000, 10000]);
    const nextMeals = (await send(`/reservations/breakfast?day=${date(1)}`)).body;
    assert.deepEqual([source, target].map((id) => nextMeals.filter((meal) => meal.reservation_id === id).length), [2, 2]);
    assert.equal((await send(`/reservations/breakfast?day=${day}`)).body.filter((meal) => meal.reservation_id === source).length, 4);
    const targetFolio = (await send("/folios")).body.find((f) => f.reservation_id === target);
    const paymentPath = sheetPath + "/stay-payments/" + paid.body.id;
    assert.equal((await send(paymentPath + "/void", {})).status, 409);
    assert.equal((await send(paymentPath + "/refunds", { amount_cents: 35001, reason: "Revisión QA" })).status, 409);
    const fresh = await send(`/folios/${targetFolio.id}/stay-payments`,
      { scope: "folio", day, method: "Efectivo", amount_cents: 5000, expected_balance_cents: 5000, full_stay: true });
    assert.equal(fresh.status, 201, fresh.body.error);
    assert.equal((await send(`/reservations/${target}/operation`, { status: "checked_out" })).status, 200);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }));

for (const type of ["dorm", "private"]) {
  test(`separa la cuenta sin mover huéspedes en ${type} y conserva la ocupación`, () =>
    reception(async ({ send, db, dorm, room, day, date, stay }) => {
      const privateRoom = type === "private";
      const sourceUnits = privateRoom ? room.units : dorm.units;
      const { body: { id } } = await send("/reservations", { ...stay, pax: privateRoom ? 3 : 4, unit_ids: sourceUnits.map((u) => u.id) });
      const { body: [original] } = await send("/folios");
      const payment = await send(`/folios/${original.id}/stay-payments`,
        { scope: "folio", day, method: "QR", full_stay: true, amount_cents: 60000, expected_balance_cents: 60000 });
      assert.equal(payment.status, 201, payment.body.error);
      const path = `/reservations/${id}/partial-stay`;
      const { body: plan } = await send(`${path}?day=${day}`);
      const result = await send(path, { version: plan.version, day, mode: "keep", guest_ids: [plan.people[1].id], holder: "Abono separado",
        source_nightly_cents: 14000, target_nightly_cents: 6000, credit_cents: 12000 });
      assert.equal(result.status, 201, result.body.error);
      const meals = (await send(`/reservations/breakfast?day=${date(1)}`)).body;
      assert.equal(meals.filter((m) => m.reservation_id === result.body.id).length, 1);
      assert.equal(meals.length, privateRoom ? 3 : 4);
      const child = (await send("/folios")).body.find((folio) => folio.reservation_id === result.body.id);
      assert.equal(child.room_id, privateRoom ? room.id : dorm.id);
      assert.deepEqual((await send(`/folios/${child.id}`)).body.entries.map((entry) => entry.split_credit_cents), [6000, 6000]);
      const occupied = db.prepare("SELECT unit_id FROM reservation_occupancy WHERE starts_on<=? AND ends_on>? ORDER BY unit_id").all(day, day);
      assert.deepEqual(occupied.map((row) => row.unit_id), sourceUnits.map((unit) => unit.id));
    }));
}
