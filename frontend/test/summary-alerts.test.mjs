import test from "node:test";
import assert from "node:assert/strict";
import { readSummary, prunePending, summaryAlert } from "../src/modules/calendar/summaryAlerts.ts";

const day = "2026-12-28";
const items = { pax: ["1-confirmed-2"], free: ["2-4"], arrivals: ["1", "3"], departures: ["5"] };

test("Al iniciar el día solo se resaltan los pendientes y cada lista se revisa por separado", () => {
  const first = readSummary(day, items, null);
  assert.equal(summaryAlert("pax", first, items), "");
  assert.equal(summaryAlert("free", first, items), "");
  assert.equal(summaryAlert("arrivals", first, items), "2 nuevas");
  const stored = JSON.stringify({ day, seen: { ...first, arrivals: items.arrivals } });
  const seen = readSummary(day, items, stored);
  assert.equal(summaryAlert("arrivals", seen, items), "");
  assert.equal(summaryAlert("departures", seen, items), "1 nueva");
  assert.deepEqual(readSummary("2026-12-29", items, stored), first);
  assert.deepEqual(readSummary(day, items, "malformado"), first);
});

test("Cambiar una reserva sin cambiar el total y revertir una salida vuelven a avisar", () => {
  assert.equal(summaryAlert("arrivals", items, { ...items, arrivals: ["3", "4"] }), "1 nueva");
  const empty = { ...items, departures: [] };
  assert.equal(summaryAlert("departures", items, empty), "");
  assert.equal(summaryAlert("departures", prunePending(items, empty), items), "1 nueva");
});

test("Las entradas y la disponibilidad avisan por cambios reales, incluso si quedan las mismas plazas", () => {
  assert.equal(summaryAlert("pax", items, { ...items, pax: ["1-in_house-2"] }), "Cambio");
  assert.equal(summaryAlert("free", items, { ...items, free: ["3-4"] }), "Cambio");
  assert.equal(summaryAlert("free", items, { ...items, free: [] }), "Cambio");
  assert.equal(summaryAlert("arrivals", items, { ...items, arrivals: ["3", "1"] }), "");
});
