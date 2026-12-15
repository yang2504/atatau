import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";
import { closeExpiredStays } from "../src/modules/reservations.js";

test("salida automática al día siguiente, turno previsto y reversión sin duplicados", async () => {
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
    await request("/auth/setup", { name: "QA", username: "qa", password: "clave-ficticia-qa" });
    await request("/users", { name: "Recepción QA", username: "recepcion", password: "clave-ficticia-qa", role: "receptionist" });
    const room = await request("/rooms", { name: "Dormitorio", type: "dorm", capacity: 5 });
    const units = (await request("/rooms")).body.find((r) => r.id === room.body.id).units;
    const day = localDay();
    const offset = (n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
    const instant = (value) => new Date(`${value}T01:00:00-04:00`);
    const weekday = (value) => (new Date(value).getUTCDay() + 6) % 7;
    const employee = db.prepare("SELECT id FROM users WHERE username='recepcion'").get().id;
    await request("/shifts", { user_id: employee, weekday: weekday(offset(-1)), start_minute: 480, duration: 360 });
    await request("/auth/login", { username: "recepcion", password: "clave-ficticia-qa" });
    const stay = { guest_name: "Titular", pax: 1, platform_id: 2, status: "in_house", folio_mode: "shared", nightly_cents: 10000 };
    async function book(index, start, end, status = "in_house") {
      const response = await request("/reservations", {
        ...stay, unit_ids: [units[index].id], check_in: offset(start), check_out: offset(end), status,
      });
      assert.equal(response.status, 201, response.body.error);
      return response.body.id;
    }
    const expired = await book(0, -3, -1);
    const today = await book(1, -2, 0);
    const future = await book(2, -1, 1);
    const neverArrived = await book(3, -3, -1, "confirmed");
    await book(0, -1, 1, "confirmed");
    const read = async (id) => (await request("/reservations")).body.find((r) => r.id === id);
    closeExpiredStays(db, instant(offset(-1)));
    assert.equal((await read(expired)).status, "in_house");
    closeExpiredStays(db, instant(day));
    closeExpiredStays(db, instant(day));
    const automatic = await read(expired);
    assert.equal(automatic.status, "checked_out");
    assert.equal(automatic.checked_out_by_name, "Automática");
    assert.equal(automatic.checkout_turn_name, "Recepción QA");
    assert.equal(db.prepare("SELECT count(*) AS n FROM reservation_departures WHERE reservation_id=?").get(expired).n, 1);
    const turn = (await request(`/cash/turns/${automatic.checkout_turn_id}`)).body;
    assert.equal(turn.departures[0].reservation_id, expired);
    assert.equal(turn.entries.length, 0);
    assert.equal((await read(today)).status, "in_house");
    assert.equal((await read(neverArrived)).status, "confirmed");
    const extending = await read(today);
    assert.equal((await request(`/reservations/${today}/extend`, {
      expected_check_in: extending.check_in, expected_check_out: extending.check_out,
      check_in: extending.check_in, check_out: offset(2), extension_nightly_cents: 10000,
    })).status, 200);
    closeExpiredStays(db, instant(offset(1)));
    assert.equal((await read(today)).status, "in_house");

    const retained = { expected_check_in: automatic.check_in, expected_check_out: automatic.check_out, expected_departure_id: automatic.departure_id };
    assert.equal((await request(`/reservations/${expired}/reopen`, retained)).status, 409);
    assert.equal((await request(`/reservations/${expired}/reopen`, {
      ...retained, check_in: automatic.check_in, check_out: offset(1), extension_nightly_cents: 10000,
    })).status, 409);
    assert.equal((await read(expired)).departure_id, automatic.departure_id);

    const path = `/reservations/${future}`;
    const before = await read(future);
    assert.equal((await request(path + "/operation", { status: "checked_out" })).status, 200);
    const departure = await read(future);
    assert.equal(departure.checked_out_by_name, "Recepción QA");
    const undo = { expected_check_out: departure.check_out, expected_departure_id: departure.departure_id };
    assert.equal((await request(path + "/reopen", undo)).status, 200);
    const restored = await read(future);
    assert.equal(restored.status, "in_house");
    assert.equal(restored.checked_out_by_name, null);
    assert.equal(restored.checked_in_at, before.checked_in_at);
    assert.equal(restored.folio_balance_cents, before.folio_balance_cents);
    assert.equal((await request(path + "/reopen", undo)).status, 409);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
