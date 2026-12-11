import { useState, type FormEvent } from "react";
import { api, localDateTime, shortDate, today } from "../lib/api";
import type { BcbRate, EuroRate } from "../lib/types";
import { Icon, Modal } from "./UI";

export function DollarRate({ canEdit }: { canEdit: boolean }) {
  const [euro, setEuro] = useState<EuroRate | null>(null);
  const [euroReady, setEuroReady] = useState(false);
  const [euroInput, setEuroInput] = useState("");
  const [euroError, setEuroError] = useState("");
  const [savingEuro, setSavingEuro] = useState(false);
  async function loadEuro() {
    setEuroReady(false);
    setEuroError("");
    try {
      const result = await api<EuroRate>("/exchange/eur");
      setEuro(result);
    } catch (error) { setEuroError((error as Error).message); }
    finally { setEuroReady(true); }
  }
  async function saveEuro(event: FormEvent) {
    event.preventDefault();
    if (savingEuro) return;
    setEuroError("");
    if (!/^\d{1,4}([.,]\d{1,4})?$/.test(euroInput)) {
      setEuroError("Ingresa Bs por euro con hasta cuatro decimales.");
      return;
    }
    setSavingEuro(true);
    try {
      await api("/exchange/eur",
        { scaled_rate: Math.round(Number(euroInput.replace(",", ".")) * 10000) }, "PUT");
      await loadEuro();
    } catch (error) { setEuroError((error as Error).message); }
    finally { setSavingEuro(false); }
  }
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<BcbRate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function consult() {
    setBusy(true);
    setError("");
    setError("");
    try {
      setResult(await api<BcbRate>("/bcb/usd"));
    } catch {
      setError("No se pudo consultar la cotización.");
    } finally {
      setBusy(false);
    }
  }

  const quote = result?.quote;
  const expired = !!quote && quote.valid_until < today();
  return <>
    <button type="button" className="button secondary compact dollar-trigger" aria-haspopup="dialog"
      onClick={() => { setOpen(true); void consult(); void loadEuro(); }}><Icon name="exchange" size={16} /> Tipos de cambio</button>
    {open && <Modal title="Tipos de cambio" onClose={() => setOpen(false)}>
      <div className="form-stack">
        {quote && <>
          <div className="bcb-quote">
            <div className="bcb-quote-label"><Icon name="cash" /> Dólar oficial del BCB</div>
            <p className="bcb-quote-value">
              <strong>Bs {Number(quote.rate).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</strong>
              <span>por 1 dólar estadounidense</span>
            </p>
            <span className={expired ? "bcb-badge expired" : "bcb-badge"}>
              {expired ? "Vigencia vencida" : "Vigente"}{result?.unavailable && " · Dato guardado"}
            </span>
          </div>
          <dl className="bcb-metadata">
            <div><dt>{expired ? "Venció el" : "Vigente hasta"}</dt><dd>{shortDate(quote.valid_until, true)}</dd></div>
            <div><dt>Última consulta exitosa</dt><dd>{localDateTime(quote.fetched_at)}</dd></div>
          </dl>
        </>}
        {busy && <p role="status">Consultando al Banco Central de Bolivia…</p>}
        {!busy && result?.unavailable && <p className="form-note" role="status">
          {quote ? "El BCB no se pudo actualizar. Se muestra el último dato guardado." : "El BCB no está disponible y todavía no hay una cotización guardada."}
        </p>}
        {error && <p role="alert">{error}</p>}
        <div className="row-actions">
          <button type="button" className="button primary compact" disabled={busy} onClick={() => { void consult(); void loadEuro(); }}>Consultar de nuevo</button>
          <a className="text-button" href={result?.source ?? "https://www.bcb.gob.bo/index.php"} target="_blank" rel="noreferrer">Ver publicación del BCB</a>
        </div>
        <section className="form-stack" aria-labelledby="euro-heading">
          <h3 id="euro-heading">Euro (EUR)</h3>
          <p role="status">{!euroReady ? "Consultando cotización del euro…" : euro?.scaled_rate
            ? `1 EUR = Bs ${(euro.scaled_rate / 10000).toLocaleString("es-BO", { maximumFractionDigits: 4 })} · ${euro.published_on ? `BCB · ${shortDate(euro.published_on, true)}` : "Respaldo manual"}`
            : "Todavía no hay cotización del euro disponible."}
          {euroReady && euro?.unavailable && euro.rate_source === "bcb" && " · Último dato del BCB guardado"}</p>
          {euro?.source && <a className="text-button" href={euro.source} target="_blank" rel="noreferrer">Ver tabla del BCB</a>}
          {canEdit && euroReady && <form className="form-stack" onSubmit={saveEuro}>
            <label>Respaldo en bolivianos por euro<input value={euroInput} onChange={event => setEuroInput(event.target.value)}
              inputMode="decimal" required /></label>
            <button className="button secondary compact" disabled={savingEuro}>Guardar respaldo del euro</button>
          </form>}
          {euroError && <p role="alert">{euroError}</p>}
        </section>
      </div>
    </Modal>}
  </>;
}
