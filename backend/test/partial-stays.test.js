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

test("una privada para cuatro con dos huéspedes admite un traslado de dos, con hojas separadas", () =>
  reception(async ({ send, db, room, dorm, day, date, stay }) => {
    db.prepare("UPDATE rooms SET capacity=4 WHERE id=?").run(room.id);
    db.prepare("UPDATE units SET capacity=4 WHERE room_id=?").run(room.id);
    const owner = (await send("/reservations", { ...stay, guest_name: "Amigas", pax: 2, unit_ids: [room.units[0].id] })).body.id;
    const moving = (await send("/reservations", { ...stay, guest_name: "Visitantes", pax: 2, unit_ids: dorm.units.slice(0, 2).map((u) => u.id) })).body.id;
    const { body: invoices } = await send("/folios");
    const oldInvoice = invoices.find((f) => f.reservation_id === moving);
    const path = `/reservations/${moving}`;
    const rooms = (await send(`${path}/private-destinations?day=${day}&end=${date(2)}`)).body;
    assert.deepEqual(rooms.map((item) => [item.room_id, item.owner_id, item.free_pax]), [[room.id, owner, 2]]);
    const move = { day, check_out: date(2), unit_ids: [room.units[0].id],
      expected_check_out: date(2), expected_last_move: null };
    assert.equal((await send(path + "/move", move)).status, 409);
    const shared = await send(path + "/move", { ...move, share_with_reservation_id: owner });
    assert.equal(shared.status, 200, shared.body.error);
    assert.equal((await send(`${path}/private-destinations?day=${day}&end=${date(2)}`)).body.length, 0);
    const current = (await send("/folios")).body.find((f) => f.reservation_id === moving);
    assert.equal(current.id, oldInvoice.id);
    assert.equal(current.room_id, room.id);
    const reservations = (await send("/reservations")).body;
    const pax = (night) => reservations.flatMap((r) => r.private_stays)
      .filter((s) => s.room_id === room.id && s.starts_on <= night && s.ends_on > night)
      .reduce((n, s) => n + s.pax, 0);
    assert.deepEqual([pax(date(-1)), pax(day), pax(date(1)), pax(date(2))], [2, 4, 4, 0]);
    const guest = reservations.find((r) => r.id === moving);
    assert.equal(guest.private_stays[0].shared, true);
    assert.equal(guest.folio_balances[current.id], 60000);
    assert.equal(guest.occupancy.some((s) => s.unit_id === room.units[0].id), false);
    const breakfasts = (await send(`/reservations/breakfast?day=${date(1)}`)).body;
    assert.equal(breakfasts.filter((entry) => entry.room_name === room.name).length, 4);
    assert.equal((await send("/reservations", { ...stay, pax: 1, unit_ids: [room.units[0].id] })).status, 409);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }));

test("compartir conserva los saldos de cada hoja individual y el consumo solo se debe en su cuenta", () =>
  reception(async ({ send, room, dorm, day, date, stay }) => {
    const owner = (await send("/reservations", { ...stay, pax: 2, folio_mode: "individual",
      unit_ids: [room.units[0].id] })).body.id;
    const guest = (await send("/reservations", { ...stay, guest_name: "Sofía", pax: 1,
      nightly_cents: 0, unit_ids: [dorm.units[0].id] })).body.id;
    const moved = await send(`/reservations/${guest}/move`, { day, share_with_reservation_id: owner,
      unit_ids: [room.units[0].id], check_out: date(2), expected_check_out: date(2), expected_last_move: null });
    assert.equal(moved.status, 200, moved.body.error);
    const invoices = (await send("/folios")).body.filter((f) => f.room_id === room.id);
    const [a, b] = invoices.filter((f) => f.reservation_id === owner);
    const c = invoices.find((f) => f.reservation_id === guest);
    const payment = await send(`/folios/${a.id}/stay-payments`, { scope: "folio", day, method: "QR",
      full_stay: true, amount_cents: 30000, expected_balance_cents: 30000 });
    assert.equal(payment.status, 201, payment.body.error);
    const charge = await send(`/folios/${c.id}/services`, { day, service: "Agua", detail: "Una botella", total_cents: 800 });
    assert.equal(charge.status, 201, charge.body.error);
    const records = (await send("/reservations")).body;
    assert.deepEqual(records.find((r) => r.id === owner).folio_balances, { [a.id]: 0, [b.id]: 30000 });
    assert.deepEqual(records.find((r) => r.id === guest).folio_balances, { [c.id]: 800 });
    assert.equal(records.flatMap((r) => r.private_stays).filter((s) => s.starts_on <= day && day < s.ends_on)
      .reduce((pax, stay) => pax + stay.pax, 0), 3);
  }));

test("el traslado parcial a una privada ocupada valida las plazas de todas las noches", () =>
  reception(async ({ send, db, room, dorm, day, date, stay }) => {
    db.prepare("UPDATE rooms SET capacity=4 WHERE id=?").run(room.id);
    db.prepare("UPDATE units SET capacity=4 WHERE room_id=?").run(room.id);
    const other = { ...stay, guest_name: "Amigas", pax: 2, unit_ids: [room.units[0].id], check_out: date(1) };
    const owner = (await send("/reservations", other)).body.id;
    const source = (await send("/reservations", stay)).body.id;
    const path = `/reservations/${source}/partial-stay`;
    const plan = (await send(`${path}?day=${day}`)).body;
    const args = { version: plan.version, day, mode: "move", guest_ids: plan.people.slice(2).map((guest) => guest.id),
      unit_ids: [room.units[0].id], share_with_reservation_id: owner, holder: "Con sus amigas",
      source_nightly_cents: 10000, target_nightly_cents: 10000, credit_cents: 0 };
    assert.equal((await send(path, args)).status, 409);
    assert.equal((await send(`/reservations/${owner}/extend`, { check_in: other.check_in, expected_check_in: other.check_in,
      check_out: date(2), expected_check_out: date(1), extension_nightly_cents: 20000 })).status, 200);
    const over = await send(path, { ...args, guest_ids: plan.people.slice(1).map((guest) => guest.id) });
    assert.equal(over.status, 409);
    const moved = await send(path, args);
    assert.equal(moved.status, 201, moved.body.error);
    const present = db.prepare("SELECT unit_id FROM reservation_occupancy WHERE reservation_id=? AND starts_on<=? AND ends_on>?").all(source, day, day);
    assert.deepEqual(present.map(({ unit_id }) => unit_id), dorm.units.slice(0, 2).map(({ id }) => id));
    assert.equal((await send("/folios")).body.find((invoice) => invoice.reservation_id === moved.body.id).room_id, room.id);
    const presentInRoom = (await send("/reservations")).body.flatMap((r) =>
      r.private_stays.filter((s) => s.room_id === room.id && s.starts_on <= day && day < s.ends_on)
        .map((s) => [r.guest_name, s.pax, s.shared]));
    assert.deepEqual(presentInRoom, [["Amigas", 2, false], ["Con sus amigas", 2, true]]);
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

test("las reservas vinculadas se editan, amplían y vuelven a dividir con el mismo abono original", () =>
  reception(async ({ send, db, day, date, stay }) => {
    const { body: { id } } = await send("/reservations", stay);
    const { body: [invoice] } = await send("/folios");
    const paid = await send(`/folios/${invoice.id}/stay-payments`,
      { scope: "folio", day, method: "QR", full_stay: true, amount_cents: 60000, expected_balance_cents: 60000 });
    assert.equal(paid.status, 201, paid.body.error);
    const cash = (await send("/cash/daily")).body;
    async function split(id, count, rate, credit) {
      const path = `/reservations/${id}/partial-stay`;
      const plan = (await send(`${path}?day=${day}`)).body;
      return send(path, { version: plan.version, day, mode: "keep", holder: "Cuenta vinculada QA",
        guest_ids: plan.people.slice(-count).map((guest) => guest.id), source_nightly_cents: rate,
        target_nightly_cents: rate, credit_cents: credit });
    }
    const first = await split(id, 2, 10000, 20000);
    assert.equal(first.status, 201, first.body.error);
    const descendant = await split(first.body.id, 1, 5000, 10000);
    assert.equal(descendant.status, 201, descendant.body.error);
    const sibling = await split(id, 1, 5000, 10000);
    assert.equal(sibling.status, 201, sibling.body.error);
    const affected = [id, first.body.id, descendant.body.id, sibling.body.id];
    const saved = (await send("/reservations")).body;
    assert.deepEqual(affected.map((id) => saved.find((r) => r.id === id).lodging_paid_cents), [30000, 10000, 10000, 10000]);
    assert.deepEqual(affected.map((id) => saved.find((r) => r.id === id).partial_stays.length), [2, 2, 1, 1]);
    const physical = (id) => saved.find((r) => r.id === id).occupancy.find((span) => span.starts_on <= day && day < span.ends_on).unit_id;
    assert.equal(new Set(affected.map(physical)).size, 4);
    assert.deepEqual((await send("/cash/daily")).body, cash);
    const path = `/reservations/${id}`;
    const dates = { check_in: stay.check_in, expected_check_in: stay.check_in, expected_check_out: stay.check_out };
    const edit = await send(path, { ...dates, check_out: stay.check_out, guest_name: "Titular corregido",
      comments: "Cambio de recepción" }, "PUT");
    assert.equal(edit.status, 200, edit.body.error);
    assert.equal((await send(path, { ...dates, check_out: date(1) }, "PUT")).status, 409);
    const extend = await send(path + "/extend", { ...dates, check_out: date(4), extension_nightly_cents: 6500 });
    assert.equal(extend.status, 200, extend.body.error);
    assert.equal((await send(path, { ...dates, expected_check_out: date(4), check_out: date(3) }, "PUT")).status, 200);
    const { body: current } = await send("/reservations");
    const source = current.find((row) => row.id === id);
    assert.equal(source.check_out, date(3));
    assert.equal(source.guest_name, "Titular corregido");
    assert.equal(source.comments, "Cambio de recepción");
    assert.equal(source.night_rates[date(2)], 6500);
    assert.equal(source.night_rates[date(3)], undefined);
    assert.equal(current.find((row) => row.id === sibling.body.id).check_out, date(2));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM folio_payments").get().n, 3);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }));

test("la extensión de una cuenta que comparte una privada respeta los cruces y mantiene ocupada la habitación", () =>
  reception(async ({ send, db, room, day, date, stay }) => {
    const original = { ...stay, pax: 2, unit_ids: [room.units[0].id] };
    const { body: { id } } = await send("/reservations", original);
    const path = `/reservations/${id}/partial-stay`;
    const { body: plan } = await send(`${path}?day=${day}`);
    const { body: child } = await send(path, { version: plan.version, day, mode: "keep", guest_ids: [plan.people[1].id],
      holder: "Cuenta privada", source_nightly_cents: 10000, target_nightly_cents: 10000, credit_cents: 0 });
    const conflict = { ...original, pax: 1, check_in: date(3), check_out: date(5) };
    const other = await send("/reservations", conflict);
    assert.equal(other.status, 201, other.body.error);
    const params = { check_in: day, expected_check_in: day, expected_check_out: stay.check_out,
      check_out: date(4), extension_nightly_cents: 8000 };
    const extend = `/reservations/${child.id}/extend`;
    assert.equal((await send(extend, params)).status, 409);
    await send(`/reservations/${other.body.id}`, { ...conflict, status: "cancelled" }, "PUT");
    assert.equal((await send(extend, params)).status, 200);
    const occupancy = db.prepare("SELECT reservation_id,ends_on FROM reservation_occupancy WHERE unit_id=? AND starts_on<=? AND ends_on>?")
      .all(room.units[0].id, date(3), date(3)).filter((row) => row.reservation_id === id);
    assert.equal(occupancy[0].ends_on, date(4));
    const saved = (await send("/reservations")).body;
    const childReservation = saved.find((row) => row.id === child.id);
    assert.equal(childReservation.check_out, date(4));
    assert.deepEqual(saved.find((row) => row.id === id).private_stays.map((s) => [s.starts_on, s.ends_on, s.pax]),
      [[date(-1), day, 2], [day, date(2), 1]]);
    assert.deepEqual(childReservation.private_stays.map((s) => [s.starts_on, s.ends_on, s.pax]), [[day, date(4), 1]]);
    const attempt = await send("/reservations", conflict);
    assert.equal(attempt.status, 409, attempt.body.error);
    const breakfasts = (await send(`/reservations/breakfast?day=${date(4)}`)).body;
    assert.deepEqual(breakfasts.map((entry) => entry.reservation_id), [child.id]);
  }));
