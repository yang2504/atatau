import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";

test("recepción y administración editan y cancelan sin borrar el historial ni omitir disponibilidad", async () => {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = "";
  async function request(path, body, method = "POST", session = cookie) {
    const response = await fetch(base + path, { method: body === undefined ? "GET" : method,
      headers: { "Content-Type": "application/json", cookie: session },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  try {
    cookie = (await request("/auth/setup", { name: "QA", username: "qa", password: "clave-ficticia-qa" })).cookie;
    for (const role of ["receptionist", "admin"]) await request("/users", { name: role, username: role, role, password: "clave-ficticia-qa" });
    await request("/rooms", { name: "Privada QA", type: "private", capacity: 2 });
    const unit = (await request("/rooms")).body[0].units[0].id;
    const owner = cookie;
    for (const [index, role] of ["receptionist", "admin"].entries()) {
      cookie = (await request("/auth/login", { username: role, password: "clave-ficticia-qa" }, "POST", "")).cookie;
      const month = `2090-0${index + 5}`;
      const original = { guest_name: "Huésped QA", pax: 1, check_in: month + "-01", check_out: month + "-03",
        platform_id: 2, status: "confirmed", folio_mode: "shared", nightly_cents: 10000, unit_ids: [unit] };
      const created = await request("/reservations", original);
      assert.equal(created.status, 201);
      const path = `/reservations/${created.body.id}`;
      const updated = { ...original, guest_name: "Huésped corregido", check_in: month + "-04", check_out: month + "-06",
        arrival_time: "18:35", nightly_cents: 12000, comments: "Cambio desde recepción" };
      assert.equal((await request(path, updated, "PUT")).status, 200);
      let saved = (await request("/reservations")).body.find((row) => row.id === created.body.id);
      for (const key of ["guest_name", "check_in", "check_out", "arrival_time", "nightly_cents", "comments"]) assert.equal(saved[key], updated[key]);
      const folio = (await request("/folios")).body.find((row) => row.reservation_id === created.body.id);
      const folioPath = `/folios/${folio.id}`;
      const busy = await request("/reservations", { ...original, check_in: month + "-08", check_out: month + "-10" });
      assert.equal((await request(path, { ...updated, check_in: month + "-08", check_out: month + "-10" }, "PUT")).status, 409);
      assert.equal((await request(path, { ...updated, status: "cancelled" }, "PUT")).status, 200);
      assert.equal(db.prepare("SELECT status FROM reservations WHERE id=?").get(created.body.id).status, "cancelled");
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM guests WHERE reservation_id=?").get(created.body.id).n, 1);
      assert.equal((await request(folioPath)).status, 200);
      const replacement = await request("/reservations", updated);
      assert.equal(replacement.status, 201, replacement.body.error);
      assert.equal((await request(path, updated, "PUT")).status, 409);
      assert.equal((await request(`/reservations/${replacement.body.id}`, { ...updated, status: "cancelled" }, "PUT")).status, 200);
      assert.equal((await request(path, updated, "PUT")).status, 200);
      assert.equal((await request(path, {}, "DELETE")).status, 404);
      assert.ok(db.prepare("SELECT id FROM reservations WHERE id=?").get(created.body.id));
      assert.ok(db.prepare("SELECT id FROM reservations WHERE id=?").get(busy.body.id));
      const day = localDay();
      const service = { day, service: "Lavandería", detail: "Dos bolsas", total_cents: 4000 };
      const baseline = (await request("/reservations")).body.find((r) => r.id === created.body.id).folio_balance_cents;
      const charge = await request(folioPath + "/services", service);
      assert.equal(charge.status, 201);
      const servicePath = folioPath + "/services/" + charge.body.id;
      const corrected = { ...service, detail: "Una bolsa", total_cents: 2000 };
      assert.equal((await request(servicePath, { ...corrected, expected: service }, "PATCH")).status, 200);
      assert.equal((await request(servicePath, { ...service, expected: service }, "PATCH")).status, 409);
      assert.equal((await request(servicePath + "/void", { expected: service, reason: "Duplicado" })).status, 409);
      const deposit = await request(folioPath + "/payments", { service_id: charge.body.id, day, method: "QR", amount_cents: 1200 });
      assert.equal(deposit.status, 201);
      assert.equal((await request(servicePath, { ...corrected, total_cents: 1100, expected: corrected }, "PATCH")).status, 409);
      const removal = { expected: corrected, reason: "Se cargó dos veces" };
      assert.equal((await request(servicePath + "/void", removal)).status, 409);
      assert.equal((await request(folioPath + "/payments/" + deposit.body.id + "/refunds", { amount_cents: 1200, reason: "Cargo duplicado" })).status, 201);
      assert.equal((await request(servicePath + "/void", removal)).status, 200);
      assert.equal((await request(servicePath + "/void", removal)).status, 404);
      assert.equal((await request(servicePath, { ...corrected, expected: corrected }, "PATCH")).status, 404);
      const details = (await request(folioPath)).body;
      assert.ok(!details.entries.some((r) => r.service_id === charge.body.id));
      assert.ok(details.refunds.some((r) => r.payment_id === deposit.body.id));
      assert.equal((await request("/reservations")).body.find((r) => r.id === created.body.id).folio_balance_cents, baseline);
      const deletion = db.prepare("SELECT after_json FROM audit_log WHERE entity='folio_service' AND action='void' AND entity_id=?").get(charge.body.id);
      assert.equal(JSON.parse(deletion.after_json).reason, removal.reason);
      const payment = await request(folioPath + "/payments", { day, lodging_day: updated.check_in, method: "Efectivo", amount_cents: 500 });
      assert.equal((await request(folioPath + `/payments/${payment.body.id}`, { day, method: "QR", amount_cents: 500 }, "PATCH")).status, 200);
      assert.equal((await request(folioPath + `/payments/${payment.body.id}/void`, {})).status, 200);
      assert.equal(db.prepare("SELECT voided FROM folio_payments WHERE id=?").get(payment.body.id).voided, 1);
      assert.equal((await request(folioPath + "/lodging-rate", { start: updated.check_in, end: updated.check_out,
        nightly_cents: 13000, expected_base: 12000, expected_rates: {} }, "PATCH")).status, 200);
      const cash = { day, detail: "Egreso QA", kind: "expense", method: "Efectivo", base_cents: 1000 };
      const entry = await request("/cash", cash);
      assert.equal((await request(`/cash/${entry.body.id}`, { ...cash, detail: "Egreso corregido", base_cents: 900 }, "PATCH")).status, 200);
      assert.equal((await request(`/cash/${entry.body.id}/void`, {})).status, 200);
      assert.equal(db.prepare("SELECT voided FROM cash_entries WHERE id=?").get(entry.body.id).voided, 1);
    }
    cookie = (await request("/auth/login", { username: "receptionist", password: "clave-ficticia-qa" }, "POST", "")).cookie;
    const movement = { day: localDay(), detail: "Insumos", method: "Efectivo", cash_box: "reserve", base_cents: 500 };
    assert.equal((await request("/cash", { ...movement, kind: "income" })).status, 409);
    assert.equal((await request("/cash/change-fund", { amount_cents: 1000 })).status, 403);
    assert.equal((await request("/cash/change-fund", { amount_cents: 1000 }, "POST", owner)).status, 201);
    assert.equal((await request("/cash", { ...movement, kind: "income", method: "QR" })).status, 400);
    const income = await request("/cash", { ...movement, kind: "income", detail: "Reposición" });
    assert.equal(income.status, 201);
    const expense = await request("/cash", { ...movement, kind: "expense", base_cents: 1200 });
    assert.equal(expense.status, 201);
    assert.equal((await request("/cash/change-funds")).body.reserve, 300);
    assert.equal((await request("/cash", { ...movement, kind: "expense" })).status, 409);
    assert.equal((await request("/cash/" + income.body.id + "/void", {})).status, 409);
    assert.equal((await request("/cash/" + expense.body.id, { ...movement, base_cents: 1600 }, "PATCH")).status, 409);
    assert.equal((await request("/cash/" + expense.body.id + "/void", {})).status, 200);
    const fund = (await request("/cash/change-fund")).body;
    assert.equal(fund.balance_cents, 1500);
    assert.equal(fund.entries.find((r) => r.source === "manual" && r.id === expense.body.id).voided, 1);
    assert.equal(db.prepare("SELECT turn_id FROM cash_entries WHERE id=?").get(income.body.id).turn_id, null);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
