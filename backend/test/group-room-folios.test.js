import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";

async function withReception(run) {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = "";
  async function request(path, body, method = "POST") {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : method,
      headers: { "Content-Type": "application/json", cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: response.status, body: await response.json() };
  }
  try {
    await request("/auth/setup", { name: "Prueba", username: "qa", password: "clave-ficticia-qa" });
    await request("/users", { name: "Recepción", username: "recepcion", password: "clave-ficticia-qa", role: "receptionist" });
    await request("/rooms", { name: "Privada", type: "private", capacity: 3 });
    await request("/rooms", { name: "Dormitorio", type: "dorm", capacity: 3 });
    await request("/auth/logout", {});
    await request("/auth/login", { username: "recepcion", password: "clave-ficticia-qa" });
    const [room, dorm] = (await request("/rooms")).body;
    const day = localDay();
    const dateAfter = (n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
    const stay = { guest_name: "Titular del grupo", pax: 4, check_in: day, check_out: dateAfter(2), platform_id: 2,
      status: "in_house", folio_mode: "shared", group_folio_by_room: 1, nightly_cents: 20001, room_assignments: [
        { room_id: room.id, pax: 2, unit_ids: [room.units[0].id], room_nightly_cents: 12000 },
        { room_id: dorm.id, pax: 2, unit_ids: dorm.units.slice(0, 2).map((unit) => unit.id), room_nightly_cents: 8001 },
      ] };
    await run({ db, request, room, dorm, day, dateAfter, stay });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}

test("las habitaciones de un grupo tienen hospedaje, servicios y pagos independientes", () =>
  withReception(async ({ db, request, room, dorm, day, dateAfter, stay }) => {
    assert.equal((await request("/reservations", { ...stay, nightly_cents: 20000 })).status, 400);
    const booking = await request("/reservations", stay);
    assert.equal(booking.status, 201, booking.body.error);
    const path = `/reservations/${booking.body.id}`;
    const sheets = (await request("/folios")).body;
    assert.equal(sheets.length, 2);
    const [a, b] = [room, dorm].map((place) => sheets.find((sheet) => sheet.room_id === place.id));
    assert.equal(a.room_pax, 2);
    assert.equal(b.room_pax, 2);
    assert.equal(a.guest_name, stay.guest_name);
    const first = `/folios/${a.id}`, second = `/folios/${b.id}`;
    const totals = async (folio) => (await request(folio)).body.entries.map((row) => row.total_cents);
    assert.deepEqual(await totals(first), [12000, 12000]);
    assert.deepEqual(await totals(second), [8001, 8001]);
    const service = await request(first + "/services", { day, service: "Lavandería", detail: "Una bolsa", total_cents: 1000 });
    assert.equal(service.status, 201);
    const paymentBody = { day, method: "QR", amount_cents: 24000, expected_balance_cents: 24000, full_stay: true };
    assert.equal((await request(first + "/stay-payments", { ...paymentBody, scope: "reservation" })).status, 409);
    assert.equal((await request(first + "/stay-payments", paymentBody)).status, 201);
    const saved = (await request("/reservations")).body[0];
    assert.deepEqual(saved.room_folios.map((folio) => folio.balance_cents), [1000, 16002]);
    assert.equal(saved.folio_balance_cents, 17002);
    const cash = (await request("/cash/daily")).body.find((row) => row.source === "stay");
    assert.equal(cash.accommodation, "Privada");
    const rateEdit = { start: day, end: dateAfter(1), nightly_cents: 10000, expected_base: 20001, expected_rates: {} };
    assert.equal((await request(second + "/lodging-rate", rateEdit, "PATCH")).status, 409);
    const addition = { name: "Persona adicional", joined_on: day, unit_id: dorm.units[2].id, nightly_cents: 900,
      expected_check_out: stay.check_out, expected_added: 0 };
    assert.equal((await request(path + "/guests", addition)).status, 201);
    assert.deepEqual(await totals(second), [8901, 8901]);
    assert.deepEqual(await totals(first), [1000, 12000, 12000]);
    const extension = { check_in: day, check_out: dateAfter(3), expected_check_in: day,
      expected_check_out: stay.check_out, extension_nightly_cents: 30001 };
    assert.equal((await request(path + "/extend", extension)).status, 200);
    assert.equal((await totals(first)).at(-1) + (await totals(second)).at(-1), 30901);
    assert.equal((await request(path, { ...stay, check_out: dateAfter(3), group_folio_by_room: 0 }, "PUT")).status, 409);
    assert.equal((await request("/folios")).body.length, 2);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }));

test("recepción separa un grupo existente y conserva los consumos, abonos y la reserva", () =>
  withReception(async ({ db, request, room, dorm, day, stay }) => {
    const booking = await request("/reservations", { ...stay, group_folio_by_room: 0 });
    assert.equal(booking.status, 201, booking.body.error);
    const [before] = (await request("/reservations")).body;
    const [original] = (await request("/folios")).body;
    const path = `/reservations/${booking.body.id}/room-folios/split`;
    const folio = `/folios/${original.id}`;
    const preview = (await request(path)).body;
    assert.deepEqual(preview.rooms.map((entry) => entry.nightly_cents), [10000, 10001]);
    const service = await request(folio + "/services", { day, service: "Lavandería", detail: "Una bolsa", total_cents: 1000 });
    const payment = await request(folio + "/payments", { day, method: "QR", service_id: service.body.id, amount_cents: 400 });
    assert.equal(payment.status, 201, payment.body.error);
    const rooms = [{ room_id: room.id, nightly_cents: 12000 }, { room_id: dorm.id, nightly_cents: 8001 }];
    const services = [{ id: service.body.id, room_id: dorm.id }];
    assert.equal((await request(path, { version: preview.version, rooms, services })).status, 409);
    const current = (await request(path)).body;
    assert.equal(current.services[0].paid_cents, 400);
    assert.equal((await request(path, { version: current.version, rooms, services: [] })).status, 400);
    assert.equal((await request("/folios")).body.length, 1);
    const paymentBefore = db.prepare("SELECT * FROM folio_payments WHERE id=?").get(payment.body.id);
    assert.equal((await request(path, { version: current.version, rooms, services })).status, 200);
    assert.equal((await request(path, { version: current.version, rooms, services })).status, 409);
    const [after] = (await request("/reservations")).body;
    for (const key of ["id", "guest_name", "check_in", "check_out", "status", "guests", "unit_ids", "occupancy"])
      assert.deepEqual(after[key], before[key]);
    assert.equal(after.group_folio_by_room, 1);
    assert.deepEqual(after.room_folios.map((sheet) => sheet.balance_cents), [24000, 16602]);
    const dormId = after.room_folios.find((sheet) => sheet.room_id === dorm.id).id;
    const paymentAfter = db.prepare("SELECT * FROM folio_payments WHERE id=?").get(payment.body.id);
    assert.deepEqual({ ...paymentAfter }, { ...paymentBefore, folio_id: dormId });
    const moved = (await request(`/folios/${dormId}`)).body.entries.find((entry) => entry.service_id === service.body.id);
    assert.equal(moved.paid_cents, 400);
    assert.equal(moved.balance_cents, 600);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }));

test("una hoja con hospedaje abonado conserva la modalidad y su cobro", () =>
  withReception(async ({ request, stay, day }) => {
    const booking = await request("/reservations", { ...stay, group_folio_by_room: 0 });
    const [original] = (await request("/folios")).body;
    const payment = await request(`/folios/${original.id}/payments`,
      { day, method: "QR", lodging_day: day, amount_cents: 400 });
    assert.equal(payment.status, 201, payment.body.error);
    const path = `/reservations/${booking.body.id}/room-folios/split`;
    assert.match((await request(path)).body.error, /abonos de hospedaje/);
    assert.equal((await request(path, {})).status, 409);
    const [reservation] = (await request("/reservations")).body;
    assert.equal(reservation.group_folio_by_room, 0);
    assert.equal(reservation.lodging_paid_cents, 400);
  }));
