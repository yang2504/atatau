import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";

async function setup(t) {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  let cookie = "";
  async function request(path, body, status = 200, method = body ? "POST" : "GET") {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status, status, path + " · " + (result.error ?? ""));
    if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    return result;
  }
  await request("/auth/setup", { name: "Prueba", username: "equipo", password: randomUUID() });
  return { request, db };
}

test("Entrada, pago por noches y anulación conservan el saldo original y el importe real de caja", async (t) => {
  const { request } = await setup(t);
  const day = localDay();
  await request("/rooms", { name: "Privada", type: "private", capacity: 2 }, 201);
  const [room] = await request("/rooms");
  const draft = { guest_name: "Grupo", pax: 2, unit_ids: [room.units[0].id], check_in: day,
    check_out: new Date(Date.parse(day) + 2 * 86400000).toISOString().slice(0, 10),
    platform_id: 1, status: "confirmed", folio_mode: "shared", nightly_cents: 10870 };
  await request("/reservations", { ...draft, check_in_payment: {
    method: "Efectivo", amount_cents: 21740, charge_rounding: "down",
  } }, 201);
  const [folio] = await request("/folios");
  const path = "/folios/" + folio.id;
  const details = await request(path);
  assert.ok(details.entries.every((row) => row.balance_cents === 0));
  const [stay] = details.stay_payments;
  assert.equal(stay.amount_cents, 21700);
  assert.equal(stay.charge_adjustment_cents, -40);
  const [reservation] = await request("/reservations");
  assert.equal(reservation.paid_nights.length, 2);
  assert.equal(reservation.folio_balance_cents, 0);
  const [income] = (await request("/cash/turns/current")).entries;
  assert.equal(income.base_cents, 21700);
  await request(path + "/stay-payments/" + stay.id + "/void", {});
  const sum = async () => (await request(path)).entries.reduce((n, row) => n + row.balance_cents, 0);
  assert.equal(await sum(), 21740);
  const pay = { day, method: "QR", scope: "folio", expected_balance_cents: 21740, amount_cents: 1050 };
  await request(path + "/stay-payments", { ...pay, charge_rounding: "up" }, 400);
  await request(path + "/stay-payments", { ...pay, amount_cents: 1100 }, 201);
  assert.equal(await sum(), 20640);
  const rest = { ...pay, amount_cents: 20640, method: "Transferencia", charge_rounding: "up", full_stay: true };
  await request(path + "/stay-payments", rest, 409);
  await request(path + "/stay-payments", { ...rest, expected_balance_cents: 20640 }, 201);
  assert.equal(await sum(), 0);
  assert.equal((await request(path)).stay_payments[0].amount_cents, 20700);

  // Tres noches de Bs 0,60. Ninguna puede asumir el ajuste de Bs 0,80 por sí sola.
  const tiny = await request("/reservations", { ...draft, check_in: "2090-02-01", check_out: "2090-02-04",
    nightly_cents: 60, stay_payment: { amount_cents: 180, method: "QR", charge_rounding: "down" } }, 201);
  const tinyBooking = (await request("/reservations")).find((r) => r.id === tiny.id);
  assert.equal(tinyBooking.lodging_adjustment_cents, -80);
  assert.equal(tinyBooking.paid_nights.length, 3);
  assert.equal(tinyBooking.lodging_paid_cents, 100);
  assert.equal(tinyBooking.folio_balance_cents, 0);
});

test("Servicio, tarjeta y euros separan ajuste del cargo, comisión y abono parcial", async (t) => {
  const { request, db } = await setup(t);
  const day = localDay();
  await request("/rooms", { name: "Privada", type: "private", capacity: 1 }, 201);
  await request("/reservations", { guest_name: "Servicios", pax: 1, check_in: "2090-01-01", check_out: "2090-01-02",
    unit_ids: [1], platform_id: 2, status: "confirmed", folio_mode: "shared", nightly_cents: 12340 }, 201);
  const path = "/folios/" + (await request("/folios"))[0].id;
  const { id } = await request(path + "/services", { day, service: "Lavandería", detail: "Bolsa", total_cents: 21740 }, 201);
  const payment = { day, method: "Tarjeta", service_id: id, amount_cents: 21740, charge_rounding: "up", card_rounding: "down" };
  await request(path + "/payments", { ...payment, charge_rounding: "otro" }, 400);
  await request(path + "/payments", { ...payment, method: "QR" }, 400);
  const paid = await request(path + "/payments", payment, 201);
  assert.equal(paid.cash_cents, 21800);
  assert.equal(paid.surcharge_cents, 1000);
  assert.equal(paid.collected_cents, 22800);
  const service = async () => (await request(path)).entries.find((row) => row.service_id === id);
  assert.equal((await service()).balance_cents, 0);
  await request(path + "/payments/" + paid.id + "/void", {});
  assert.equal((await service()).balance_cents, 21740);
  const original = await request(path + "/payments", {
    day, method: "QR", amount_cents: 21740, service_id: id,
  }, 201);
  const edited = await request(path + "/payments/" + original.id, {
    day, method: "QR", amount_cents: 21740, charge_rounding: "down",
  }, 200, "PATCH");
  assert.equal((await service()).paid_cents, 21700);
  assert.equal((await service()).balance_cents, 0);
  await request(path + "/payments/" + edited.id + "/void", {});
  assert.equal((await service()).balance_cents, 21740);
  db.prepare("INSERT INTO bcb_eur_rate VALUES(1,?,?,?)").run("8.0000", day, new Date().toISOString());
  const euros = { day, method: "Euros", service_id: id, amount_cents: 21740, scaled_rate: 80000,
    foreign_cents: 2700, round_foreign_down: true };
  await request(path + "/payments", { ...euros, foreign_cents: 2500 }, 400);
  await request(path + "/payments", euros, 201);
  assert.equal((await service()).balance_cents, 140);
  const rest = await request(path + "/payments", { day, method: "Otro", service_id: id,
    amount_cents: 140, charge_rounding: "down" }, 201);
  assert.equal(rest.cash_cents, 100);
  assert.equal((await service()).balance_cents, 0);
});

test("Ventas Pub y movimientos de caja validan el precio, los límites de tarjeta y la corrección", async (t) => {
  const { request } = await setup(t);
  const day = localDay();
  const item = await request("/pub", { name: "Jugo", price_cents: 1125 }, 201);
  const path = "/pub/" + item.id + "/movements";
  await request(path, { kind: "in", quantity: 4, detail: "Inicial" }, 201);
  const sale = { kind: "sale", method: "Tarjeta", quantity: 2, base_cents: 2250, charge_rounding: "down", card_rounding: "up" };
  await request(path, { ...sale, base_cents: 2200 }, 409);
  const sold = await request(path, sale, 201);
  assert.equal(sold.cash_cents, 2200);
  assert.equal(sold.collected_cents, 2400);
  const [product] = await request("/pub");
  assert.equal(product.price_cents, 1125);
  assert.equal(product.stock, 2);
  const cash = { day, detail: "Ingreso", method: "Tarjeta", base_cents: 900, kind: "income", card_rounding: "down" };
  await request("/cash", { ...cash, base_cents: 150 }, 400);
  const entry = await request("/cash", cash, 201);
  assert.equal(entry.collected_cents, 900);
  await request("/cash/" + entry.id, { ...cash, card_rounding: "up" }, 200, "PATCH");
  assert.equal((await request("/cash/daily")).find((row) => row.id === entry.id).surcharge_cents, 100);
});

test("El total entero acordado se conserva en la reserva, las noches, la hoja y caja", async (t) => {
  const { request } = await setup(t);
  const day = localDay();
  await request("/rooms", { name: "Privada", type: "private", capacity: 2 }, 201);
  const [room] = await request("/rooms");
  const draft = { guest_name: "Hostelworld", pax: 1, unit_ids: [room.units[0].id], check_in: day,
    check_out: new Date(Date.parse(day) + 15 * 86400000).toISOString().slice(0, 10),
    platform_id: 3, status: "confirmed", folio_mode: "shared", nightly_cents: 15253 };
  await request("/reservations", { ...draft, lodging_total_cents: 228795 }, 400);
  const { id } = await request("/reservations", { ...draft, lodging_total_cents: 228800 }, 201);
  const path = "/reservations/" + id;
  for (const total of [228800, 228700, 225000]) {
    await request(path, { ...draft, lodging_total_cents: total }, 200, "PUT");
    const [r] = await request("/reservations");
    assert.equal(r.nightly_cents, 15253);
    assert.equal(r.folio_balance_cents, total);
    assert.equal(r.has_custom_rates, false);
    assert.equal(Object.values(r.night_rates).reduce((sum, n) => sum + n, 0), total);
    assert.ok(Object.values(r.night_rates).every((n) => n % 100 === 0));
  }
  await request(path, { ...draft, stay_payment: { method: "Efectivo", amount_cents: 225000 } }, 200, "PUT");
  const [paid] = await request("/reservations");
  assert.equal(paid.paid_nights.length, 15);
  assert.equal(paid.folio_balance_cents, 0);
  assert.equal((await request("/cash/turns/current")).entries[0].base_cents, 225000);
  await request(path, { ...draft, lodging_total_cents: 228800 }, 409, "PUT");
});

test("Desayuno por mañana, validación de fechas, traslado y recorte de la estadía", async (t) => {
  const { request } = await setup(t);
  const date = (n) => new Date(Date.parse(localDay()) + n * 86400000).toISOString().slice(0, 10);
  await request("/rooms", { name: "Privada", type: "private", capacity: 2 }, 201);
  const [room] = await request("/rooms");
  const draft = { guest_name: "Prueba", pax: 2, unit_ids: [room.units[0].id], check_in: date(1), check_out: date(5),
    platform_id: 3, status: "confirmed", folio_mode: "shared", nightly_cents: 15253, lodging_total_cents: 61000 };
  for (const breakfast_days of [[date(1)], [date(6)], [date(2), date(2)], ["fecha"], 2])
    await request("/reservations", { ...draft, breakfast_days }, 400);
  const { id } = await request("/reservations", { ...draft, breakfast_days: [date(2), date(5)] }, 201);
  const path = "/reservations/" + id;
  const report = async (n) => (await request("/reservations/breakfast?day=" + date(n))).length;
  assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map(report)), [0, 2, 0, 0, 2]);
  const moved = { ...draft, check_in: date(2), check_out: date(6), lodging_total_cents: undefined };
  await request(path, moved, 200, "PUT");
  const [r] = await request("/reservations");
  assert.deepEqual(r.breakfast_days, [date(3), date(6)]);
  assert.equal(r.folio_balance_cents, 61000);
  assert.equal(r.has_custom_rates, false);
  await request(path, { ...moved, check_out: date(5) }, 200, "PUT");
  assert.deepEqual((await request("/reservations"))[0].breakfast_days, [date(3)]);
  await request(path, { ...moved, check_out: date(5), breakfast: 1, breakfast_days: [] }, 200, "PUT");
  assert.equal(await report(4), 2);
  await request(path, { ...moved, check_out: date(5), breakfast: 0, breakfast_days: [] }, 200, "PUT");
  assert.equal(await report(4), 0);
});
