import { date } from "../core/validation.js";
import { localDay } from "../core/charges.js";

const source = "https://www.bcb.gob.bo/index.php";

export function readOfficialRate(html) {
  const card = html.match(/<article\b[^>]*class="[^"]*\bis-tc-oficial\b[^"]*"[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  const rate = card?.match(/<span\b[^>]*class="[^"]*\bbcb-tco-num\b[^"]*"[^>]*>\s*(\d{1,3}[,.]\d{2,4})\s*<\/span>/i)?.[1];
  const until = card?.match(/<time\b[^>]*datetime="(\d{4}-\d{2}-\d{2})"/i)?.[1];
  if (!rate || !until || Number(rate.replace(",", ".")) <= 0)
    throw new Error("No se reconoció el tipo de cambio oficial en el BCB.");
  return { rate: rate.replace(",", "."), valid_until: date(until) };
}

const euroSource = "https://www.bcb.gob.bo/librerias/indicadores/otras/anteriores.php";
const months = "ENERO FEBRERO MARZO ABRIL MAYO JUNIO JULIO AGOSTO SEPTIEMBRE OCTUBRE NOVIEMBRE DICIEMBRE".split(" ");

export function readEuroRate(html) {
  const heading = html.match(/TABLA DE COTIZACIONES DEL\s+(\d{1,2})\s+DE\s+([A-Z]+)\s+DE\s+(\d{4})/i);
  const row = html.match(/<td\b[^>]*>\s*EUR\s*<\/td>\s*<td\b[^>]*>\s*(\d{1,3}[.,]\d{2,6})\s*<\/td>/i);
  if (!heading || !row) throw new Error("No se reconoció la cotización del euro en el BCB.");
  const [, day, month, year] = heading;
  const published_on = date(`${year}-${String(months.indexOf(month.toUpperCase()) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`);
  const rate = row[1].replace(",", ".");
  if (Number(rate) <= 0 || published_on > localDay()) throw new Error("Cotización del euro inválida.");
  return { rate, valid_until: published_on };
}

export function euroPaymentRate(db, quote = db.prepare("SELECT rate,valid_until FROM bcb_eur_rate WHERE id=1").get()) {
  if (quote) return { scaled_rate: Math.round(Number(quote.rate) * 10000), source: "bcb", published_on: quote.valid_until };
  const manual = db.prepare("SELECT scaled_rate FROM euro_exchange_rate WHERE id=1").get();
  return manual ? { ...manual, source: "manual" } : null;
}

export function paymentRate(db, quote = db.prepare("SELECT rate,valid_until FROM bcb_usd_rate WHERE id=1").get()) {
  if (quote && quote.valid_until >= localDay())
    return { scaled_rate: Math.round(Number(quote.rate) * 10000), source: "bcb" };
  const manual = db.prepare("SELECT scaled_rate FROM lodging_exchange_rate WHERE id=1").get();
  return manual ? { ...manual, source: "manual" } : null;
}

export function bcbRateHandler(db, request = fetch, currency = "USD") {
  const euro = currency === "EUR";
  const table = euro ? "bcb_eur_rate" : "bcb_usd_rate";
  const url = euro ? euroSource : source;
  const parse = euro ? readEuroRate : readOfficialRate;
  const saved = db.prepare(`SELECT rate,valid_until,fetched_at FROM ${table} WHERE id=1`);
  const save = db.prepare(`INSERT INTO ${table}(id,rate,valid_until,fetched_at) VALUES(1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET rate=excluded.rate,valid_until=excluded.valid_until,
      fetched_at=excluded.fetched_at WHERE excluded.valid_until>=${table}.valid_until`);
  let pending;
  let retryAfter = 0;
  let unavailable = false;

  async function refresh() {
    try {
      const response = await request(url, {
        signal: AbortSignal.timeout(6000),
        redirect: "error",
      });
      if (!response.ok) throw new Error("El BCB no respondió.");
      const quote = parse(await response.text());
      unavailable = !save.run(quote.rate, quote.valid_until, new Date().toISOString()).changes;
    } catch {
      unavailable = true;
    } finally {
      retryAfter = Date.now() + (unavailable ? 60_000 : 300_000);
    }
  }

  return async (req, res) => {
    if (pending) await pending;
    else if (Date.now() >= retryAfter) {
      pending = refresh().finally(() => { pending = null; });
      await pending;
    }
    const quote = saved.get() ?? null;
    if (euro) {
      const rate = euroPaymentRate(db, quote);
      return res.json({ scaled_rate: rate?.scaled_rate ?? null, rate_source: rate?.source ?? null,
        published_on: rate?.published_on ?? null, source: url, unavailable });
    }
    res.json({ quote, source, unavailable, lodging_rate: paymentRate(db, quote) });
  };
}
