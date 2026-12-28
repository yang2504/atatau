export type SummaryKey = "pax" | "free" | "arrivals" | "departures";
export type SummaryItems = Record<SummaryKey, string[]>;

export function readSummary(day: string, items: SummaryItems, stored: string | null): SummaryItems {
  const initial = { pax: items.pax, free: items.free, arrivals: [], departures: [] };
  try {
    const saved = JSON.parse(stored ?? "null");
    if (saved?.day === day && Object.keys(initial).every((key) =>
      Array.isArray(saved.seen?.[key]) && saved.seen[key].every((v: unknown) => typeof v === "string")
    )) return saved.seen;
  } catch { /* Una preferencia dañada no debe impedir el acceso al calendario. */ }
  return initial;
}

// Una salida revertida debe volver a avisar aunque su reserva ya se haya revisado.
export function prunePending(seen: SummaryItems, items: SummaryItems): SummaryItems {
  const arrivals = seen.arrivals.filter((id) => items.arrivals.includes(id));
  const departures = seen.departures.filter((id) => items.departures.includes(id));
  return arrivals.length === seen.arrivals.length && departures.length === seen.departures.length
    ? seen : { ...seen, arrivals, departures };
}

export function summaryAlert(key: SummaryKey, seen: SummaryItems, items: SummaryItems) {
  const known = new Set(seen[key]);
  const count = items[key].filter((id) => !known.has(id)).length;
  if (key === "arrivals" || key === "departures")
    return count ? count === 1 ? "1 nueva" : count + " nuevas" : "";
  return count || known.size !== items[key].length ? "Cambio" : "";
}
