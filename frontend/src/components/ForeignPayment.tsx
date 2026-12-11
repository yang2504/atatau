import { useEffect, useState } from "react";
import { api, shortDate } from "../lib/api";
import { cents, money, foreignPaymentMethods } from "../lib/money";
import type { BcbRate, EuroRate } from "../lib/types";

export function foreignFields(form: FormData, method: string, prefix = "payment") {
  if (!foreignPaymentMethods.includes(method)) return {};
  const rate = Number(form.get(prefix + "_rate"));
  if (!rate) throw new Error("Espera una cotización disponible antes de cobrar.");
  const box = form.get(prefix + "_box");
  if (box === "insufficient") throw new Error("El efectivo disponible no alcanza para entregar el cambio.");
  const agreed = String(form.get(prefix + "_agreed") ?? "").trim();
  if (agreed && !/^\d{1,7}$/.test(agreed)) throw new Error("Ingresa el equivalente acordado en bolivianos enteros.");
  return {
    round_usd_down: form.get(prefix + "_round_down") === "yes" || undefined,
    foreign_cents: cents(String(form.get(prefix + "_received"))),
    agreed_cents: agreed ? cents(agreed) : undefined,
    charge_rounding: form.get(prefix + "_charge") ?? undefined,
    change_rounding: form.get(prefix + "_change") ?? undefined,
    scaled_rate: rate,
    change_box: box || null,
  };
}

export function ForeignPayment({ base, method, prefix = "payment", replacing, canRoundCharge = true }: { base: number; method: string; prefix?: string; replacing?: number; canRoundCharge?: boolean }) {
  const euro = method === "Euros";
  const currency = euro ? "EUR" : "USD";
  const [input, setInput] = useState("");
  const [roundDown, setRoundDown] = useState(false);
  const [agreedText, setAgreedText] = useState("");
  const [chargeRounding, setChargeRounding] = useState("exact");
  const [changeRounding, setChangeRounding] = useState("exact");
  const [selectedBox, setSelectedBox] = useState<"petty" | "reserve" | "">("");
  const [quote, setQuote] = useState<(NonNullable<BcbRate["lodging_rate"]> & { published_on?: string | null }) | null>(null);
  const [funds, setFunds] = useState<{ petty: number; reserve: number } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const rate = euro
      ? api<EuroRate>("/exchange/eur").then(({ scaled_rate, rate_source, published_on }) =>
        scaled_rate && rate_source ? { scaled_rate, source: rate_source, published_on } : null)
      : api<BcbRate>("/bcb/usd").then(result => result.lodging_rate);
    Promise.all([rate, api<{ petty: number; reserve: number }>(replacing ? `/cash/change-funds?replacing=${replacing}` : "/cash/change-funds")])
      .then(([result, balances]) => {
        if (!active) return;
        setQuote(result);
        setFunds(balances);
        if (!result) setError(euro ? "No hay cotización del BCB disponible. Administración puede guardar un respaldo en Tipos de cambio." : "Falta una cotización vigente. Administración puede guardar el tipo de cambio de respaldo en Configuración.");
      }).catch(() => { if (active) setError("No se pudo consultar el cambio. Vuelve a abrir el cobro."); });
    return () => { active = false; };
  }, [replacing, euro]);
  const received = /^\d{1,7}([.,]\d{1,2})?$/.test(input) ? cents(input) : 0;
  const converted = quote ? Math.round(received * quote.scaled_rate / 10000) : 0;
  const canAdjustCharge = canRoundCharge && base % 100 !== 0;
  const effectiveChargeRounding = canAdjustCharge ? chargeRounding : "exact";
  const charge = effectiveChargeRounding === "down" ? Math.floor(base / 100) * 100
    : effectiveChargeRounding === "up" ? Math.ceil(base / 100) * 100 : base;
  const agreed = /^\d{1,7}$/.test(agreedText) ? cents(agreedText) : converted;
  const usdFloor = !euro && quote && charge > 0 ? Math.floor(charge * 100 / quote.scaled_rate) : 0;
  const usdCeil = !euro && quote && charge > 0 ? Math.ceil(charge * 100 / quote.scaled_rate) : 0;
  const roundedDown = roundDown && usdFloor > 0 && received === usdFloor * 100 && converted < charge;
  const difference = agreed - charge;
  const change = difference <= 0 ? 0 : changeRounding === "up" ? Math.ceil(difference / 100) * 100
    : changeRounding === "down" ? Math.floor(difference / 100) * 100 : difference;
  const pettyAvailable = !!funds && funds.petty >= change;
  const reserveAvailable = !!funds && funds.reserve >= change;
  const suggestedBox = pettyAvailable ? "petty" : reserveAvailable ? "reserve" : "";
  const box = selectedBox || suggestedBox;
  const canGiveChange = box === "petty" ? pettyAvailable : box === "reserve" && reserveAvailable;
  return <fieldset className="form-stack"><legend>Pago en {method.toLowerCase()}</legend>
    <label>{method} recibidos ({currency})<input name={prefix + "_received"} inputMode="decimal"
      value={input} onChange={e => { setInput(e.target.value); setRoundDown(false); }} placeholder="0,00" /></label>
    {usdCeil > usdFloor && <div className="row-actions" aria-label="Redondear a dólares enteros">
      <button type="button" className="button secondary compact" disabled={!usdFloor}
        onClick={() => { setInput(String(usdFloor)); setRoundDown(true); }}>Redondear abajo · USD {usdFloor}</button>
      <button type="button" className="button secondary compact"
        onClick={() => { setInput(String(usdCeil)); setRoundDown(false); }}>Redondear arriba · USD {usdCeil}</button>
    </div>}
    {canAdjustCharge && <label>Redondear el cargo en Bs
      <select name={prefix + "_charge"} value={effectiveChargeRounding} onChange={e => setChargeRounding(e.target.value)}>
        <option value="exact">Importe original · {money(base)}</option>
        <option value="down" disabled={base < 100}>Hacia abajo · {money(Math.floor(base / 100) * 100)}</option>
        <option value="up">Hacia arriba · {money(Math.ceil(base / 100) * 100)}</option>
      </select>
    </label>}
    {quote && received > 0 && <>
      <label>Equivalente acordado en Bs (opcional)
        <input name={prefix + "_agreed"} inputMode="numeric" value={agreedText}
          onChange={e => setAgreedText(e.target.value)} placeholder="Importe entero acordado con el huésped" />
      </label>
      {converted % 100 !== 0 && <div className="row-actions">
        <button type="button" className="button secondary compact" disabled={converted < 100}
          onClick={() => setAgreedText(String(Math.floor(converted / 100)))}>Equivalente abajo · {money(Math.floor(converted / 100) * 100)}</button>
        <button type="button" className="button secondary compact"
          onClick={() => setAgreedText(String(Math.ceil(converted / 100)))}>Equivalente arriba · {money(Math.ceil(converted / 100) * 100)}</button>
      </div>}
    </>}
    {difference > 0 && difference % 100 !== 0 && <label>Redondear el vuelto en Bs
      <select name={prefix + "_change"} value={changeRounding} onChange={e => setChangeRounding(e.target.value)}>
        <option value="exact">Importe exacto · {money(difference)}</option>
        <option value="down">Hacia abajo · {money(Math.floor(difference / 100) * 100)}</option>
        <option value="up">Hacia arriba · {money(Math.ceil(difference / 100) * 100)}</option>
      </select>
    </label>}
    <input type="hidden" name={prefix + "_round_down"} value={roundedDown ? "yes" : ""} />
    <input type="hidden" name={prefix + "_rate"} value={quote?.scaled_rate ?? ""} />
    <input type="hidden" name={prefix + "_box"} value={change <= 0 ? "" : canGiveChange ? box : "insufficient"} />
    <div aria-live="polite">{error || (!quote ? "Consultando tipo de cambio…" : <>
      <small>1 {currency} = {quote.scaled_rate / 10000} Bs · {quote.source === "bcb" ? (quote.published_on ? `BCB · ${shortDate(quote.published_on, true)}` : "BCB") : "Tipo de cambio de respaldo"}</small>
      {received > 0 && <p>Conversión de referencia <strong>{money(converted)}</strong><br />
        {agreed !== converted && <>Equivalente acordado <strong>{money(agreed)}</strong><br /></>}
        {charge !== base && <>Cargo ajustado <strong>{money(charge)}</strong><br /></>}
        {difference < 0 ? (roundedDown || agreed !== converted ? `Quedará pendiente ${money(-difference)}` : `Faltan ${money(-difference)}`)
          : <>Cambio a entregar <strong>{money(change)}</strong></>}</p>}
    </>)}</div>
    {received > 0 && change > 0 && funds && <>
      <label>Caja para el vuelto
        <select value={box} onChange={e => setSelectedBox(e.target.value as "petty" | "reserve")}>
          {!box && <option value="" disabled>Sin efectivo suficiente</option>}
          <option value="petty" disabled={!pettyAvailable}>Caja del turno · {money(funds.petty)} disponibles</option>
          <option value="reserve" disabled={!reserveAvailable}>Caja Chica · {money(funds.reserve)} disponibles</option>
        </select>
      </label>
      {!canGiveChange && <p role="status">
        {suggestedBox ? "La caja elegida no cubre el vuelto. Selecciona la caja disponible." : "Ninguna caja tiene efectivo suficiente para el vuelto."}
      </p>}
    </>}
  </fieldset>;
}
