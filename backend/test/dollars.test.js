import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/core/database.js";
import { localDay } from "../src/core/charges.js";

test("cobros USD de reserva y hoja, cambio del turno o de Caja Chica y reversión atómica", async () => {
  const db = openDatabase(":memory:");
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = "";
  async function request(path, body, method = "POST", session = cookie) {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : method,
      headers: { "Content-Type": "application/json", cookie: session },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  try {
    cookie = (await request("/auth/setup", { name: "QA", username: "qa", password: "clave-ficticia-qa" })).cookie;
    await request("/users", { name: "Recepción", username: "recepcion", password: "clave-ficticia-qa", role: "receptionist" });
    await request("/rooms", { name: "Privada", type: "private", capacity: 2 });
    assert.equal((await request("/lodging-exchange-rate", { scaled_rate: 69550 }, "PUT")).status, 200);
    assert.equal((await request("/cash/change-fund", { amount_cents: 3910 })).status, 201);
    assert.equal((await request("/exchange/eur", { scaled_rate: 80000 }, "PUT")).status, 200);
    db.prepare("INSERT INTO bcb_eur_rate VALUES(1,?,?,?)").run("8.0000", localDay(), new Date().toISOString());
    db.prepare("UPDATE euro_exchange_rate SET scaled_rate=75000").run();
    const rooms = (await request("/rooms")).body;
    cookie = (await request("/auth/login", { username: "recepcion", password: "clave-ficticia-qa" })).cookie;
    const day = localDay();
    const payment = { method: "Dólares", amount_cents: 10000, usd_cents: 2000, scaled_rate: 69550 };
    const draft = { guest_name: "Dólares", pax: 1, check_in: "2090-01-01", check_out: "2090-01-03",
      platform_id: 1, status: "confirmed", folio_mode: "shared", nightly_cents: 5000, unit_ids: [rooms[0].units[0].id],
      stay_payment: payment };
    assert.equal((await request("/cash/change-fund", { amount_cents: 3910 })).status, 403);
    assert.equal((await request("/exchange/eur", { scaled_rate: 90000 }, "PUT")).status, 403);
    assert.equal((await request("/reservations", { ...draft, stay_payment: { ...payment, usd_cents: 3000 } })).status, 409);
    assert.equal((await request("/reservations")).body.length, 0);
    const fund = { day, kind: "income", method: "Efectivo", detail: "Saldo", base_cents: 3910 };
    assert.equal((await request("/cash", { ...fund, cash_box: "pub" })).status, 201);
    assert.equal((await request("/reservations", draft)).status, 201);
    assert.deepEqual((await request("/cash/change-funds")).body, { petty: 0, reserve: 0 });
    const receipt = (await request("/cash/turns/current")).body.entries.find(row => row.method === "Dólares");
    assert.equal(receipt.foreign_cents, 2000);
    assert.equal(receipt.converted_cents, 13910);
    assert.equal(receipt.change_box, "reserve");
    const folioPath = "/folios/" + (await request("/folios")).body[0].id;
    assert.equal((await request(folioPath + "/stay-payments/" + receipt.id + "/void", {})).status, 200);
    assert.equal((await request("/cash", { ...fund, cash_box: "petty" })).status, 201);
    const service = await request(folioPath + "/services", { day, service: "Bebida", detail: "QA", total_cents: 10000 });
    const abono = { ...payment, day, service_id: service.body.id };
    assert.equal((await request(folioPath + "/payments", { ...abono, usd_cents: 100 })).status, 400);
    assert.equal((await request(folioPath + "/payments", { ...abono, scaled_rate: 69500 })).status, 409);
    assert.equal((await request(folioPath + "/payments", { ...abono, change_box: "otra" })).status, 400);
    assert.equal((await request(folioPath + "/payments", { ...abono, change_box: "pub" })).status, 400);
    const euroPayment = { ...abono, method: "Euros", foreign_cents: 1700, scaled_rate: 80000, change_box: "reserve" };
    const euroReceipt = await request(folioPath + "/payments", euroPayment);
    assert.equal(euroReceipt.status, 201);
    const euros = (await request("/cash/turns/current")).body.entries.find(row => row.method === "Euros");
    assert.equal(euros.foreign_cents, 1700);
    assert.equal(euros.change_cents, 3600);
    assert.equal(euros.change_box, "reserve");
    assert.equal((await request("/cash/pub/summary")).body.cash_cents, 3910);
    assert.deepEqual((await request("/cash/change-funds")).body, { petty: 3910, reserve: 310 });
    assert.equal((await request(folioPath + "/payments/" + euroReceipt.body.id + "/void", {})).status, 200);
    assert.equal((await request(folioPath + "/payments", { ...abono, change_box: "petty", usd_cents: 2001 })).status, 409);
    assert.equal((await request(folioPath + "/payments", { ...abono, change_box: "petty" })).status, 201);
    assert.deepEqual((await request("/cash/change-funds")).body, { petty: 0, reserve: 3910 });
    const result = (await request(folioPath)).body.entries.find(row => row.service_id === service.body.id);
    assert.equal(result.balance_cents, 0);
    assert.equal(result.payments.filter(row => !row.voided).length, 1);
    // Una caja con efectivo de un turno anterior se mantiene en el historial.
    assert.equal((await request("/cash", { ...fund, cash_box: "petty" })).status, 201);
    const oldTurn = (await request("/cash/turns/current")).body.id;
    db.prepare("UPDATE cash_turns SET window_key=?, closed_at=? WHERE id=?")
      .run("outside:2090-01-01T04:00:00.000Z", new Date().toISOString(), oldTurn);
    assert.deepEqual((await request("/cash/change-funds")).body, { petty: 0, reserve: 3910 });
    const roundedNight = { ...payment, day, lodging_day: draft.check_in, amount_cents: 5000,
      foreign_cents: 700, round_usd_down: true, change_box: null };
    assert.equal((await request(folioPath + "/payments", { ...roundedNight, foreign_cents: 600 })).status, 400);
    assert.equal((await request(folioPath + "/payments", roundedNight)).body.cash_cents, 4869);
    const rounded = (await request(folioPath)).body.entries.find(row => row.lodging_day === draft.check_in);
    assert.equal(rounded.balance_cents, 131);
    assert.equal((await request(folioPath + "/payments/" + rounded.payments.find(row => !row.voided).id + "/void", {})).status, 200);

    const roundedStay = await request("/reservations", { ...draft, check_in: "2090-02-01", check_out: "2090-02-03",
      stay_payment: { ...payment, foreign_cents: 1400, round_usd_down: true, change_box: null } });
    assert.equal(roundedStay.status, 201, roundedStay.body.error);
    const reservation = (await request("/reservations")).body.find(row => row.id === roundedStay.body.id);
    assert.equal(reservation.lodging_paid_cents, 9737);
    const cash = (await request("/cash/turns/current")).body.entries.find(row => row.reservation_id === roundedStay.body.id);
    assert.equal(cash.change_cents, 0);
    assert.equal(cash.base_cents, 9737);

    const up = await request(folioPath + "/payments", { ...roundedNight, foreign_cents: 800,
      change_box: "reserve", round_usd_down: false });
    assert.equal(up.status, 201, up.body.error);
    const upRow = (await request("/cash/turns/current")).body.entries.find(row => row.id === up.body.id && row.source === "folio");
    assert.equal(upRow.change_cents, 564);
    assert.equal((await request(folioPath + "/payments/" + up.body.id + "/void", {})).status, 200);

    const serviceBob = await request(folioPath + "/services", { day, service: "Ajuste", detail: "QA", total_cents: 21740 });
    const agreed = { ...payment, day, service_id: serviceBob.body.id, amount_cents: 21740,
      foreign_cents: 1800, agreed_cents: 22000, charge_rounding: "down", change_box: "reserve" };
    assert.equal((await request(folioPath + "/payments", { ...agreed, agreed_cents: 22001 })).status, 400);
    const adjustedPay = await request(folioPath + "/payments", agreed);
    assert.equal(adjustedPay.status, 201, adjustedPay.body.error);
    const adjusted = (await request(folioPath)).body.entries.find(row => row.service_id === serviceBob.body.id);
    assert.equal(adjusted.total_cents, 21700);
    assert.equal(adjusted.balance_cents, 0);
    const adjustedCash = (await request("/cash/turns/current")).body.entries.find(row => row.source === "folio" && row.id === adjustedPay.body.id);
    assert.equal(adjustedCash.agreed_cents, 22000);
    assert.equal(adjustedCash.converted_cents, 12519);
    assert.equal(adjustedCash.change_cents, 300);
    assert.equal((await request(folioPath + "/payments/" + adjustedPay.body.id + "/void", {})).status, 200);
    const restored = (await request(folioPath)).body.entries.find(row => row.service_id === serviceBob.body.id);
    assert.equal(restored.balance_cents, 21740);
    const roundedChange = await request(folioPath + "/payments", { ...agreed, charge_rounding: "exact", change_rounding: "up" });
    assert.equal(roundedChange.status, 201, roundedChange.body.error);
    assert.equal((await request("/cash/change-fund")).body.balance_cents, 3610);
    assert.equal((await request(folioPath + "/payments/" + roundedChange.body.id + "/void", {})).status, 200);

    const adjustedStay = await request("/reservations", { ...draft, nightly_cents: 5001,
      check_in: "2090-03-01", check_out: "2090-03-03",
      stay_payment: { ...payment, amount_cents: 10002, agreed_cents: 10000, charge_rounding: "down", change_box: null } });
    assert.equal(adjustedStay.status, 201, adjustedStay.body.error);
    const adjustedReservation = (await request("/reservations")).body.find(row => row.id === adjustedStay.body.id);
    assert.equal(adjustedReservation.lodging_paid_cents, 10000);
    assert.equal(adjustedReservation.lodging_adjustment_cents, -2);
    assert.equal(adjustedReservation.paid_nights.length, 2);

    const exact = { ...payment, day, lodging_day: draft.check_in, amount_cents: 696, usd_cents: 100 };
    assert.equal((await request(folioPath + "/payments", exact)).status, 201);
    const exactRow = (await request("/cash/turns/current")).body.entries.find(row => row.foreign_cents === 100);
    assert.equal(exactRow.change_cents, 0);
    assert.equal(exactRow.change_box, null);
    assert.deepEqual((await request("/cash/change-funds")).body, { petty: 0, reserve: 3910 });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
