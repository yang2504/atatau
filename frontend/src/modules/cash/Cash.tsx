import { createPortal } from "react-dom";
import { useEffect, useState, type FormEvent } from "react";
import { ErrorBox, Icon, Modal } from "../../components/UI";
import { PaymentOptions, paymentFields } from "../../components/PaymentOptions";
import { RoundInput } from "../../components/Rounding";
import { api, localDateTime, shortDate, today } from "../../lib/api";
import { amountText, cents, money, paymentMethods } from "../../lib/money";
import type { Data, User } from "../../lib/types";

type Entry = {
  source: "manual" | "folio" | "stay" | "pop" | "refund" | "change" | "fund";
  foreign_cents: number | null;
  scaled_rate: number;
  converted_cents: number;
  agreed_cents: number | null;
  change_cents: number;
  change_box: string | null;
  id: number;
  day: string;
  kind: "income" | "expense";
  detail: string;
  accommodation: string | null;
  reservation_id: number | null;
  base_cents: number;
  physical_cents: number;
  surcharge_cents: number;
  method: string;
  author: string;
  voided: number;
  recorded_at: string | null;
};
type Turn = {
  id: number | null; started_at: string | null; expires_at: string | null; ended_at: string | null;
  author: string; window_key: string | null; refresh_at?: string | null;
  departures?: { reservation_id: number; guest_name: string; scheduled_at: string; recorded_at: string; automatic: number }[];
};
type HistoricalTurn = Turn & { id: number; started_at: string; expires_at: string };
type ChangeFund = { balance_cents: number; initialized: boolean; entries: Entry[] };
type CamiloEstimate = {
  estimated_cents: number;
  reservations: { reservation_id: number; guest_name: string; accommodation: string | null; check_in: string; check_out: string; amount_cents: number }[];
};
const outsideSchedule = (turn: Turn) => /^(outside|extra):/.test(turn.window_key ?? "");
const sources = { manual: "Manual", folio: "Hoja de consumo", stay: "Cobro de estadía", pop: "Venta Pub", refund: "Reembolso", change: "Vuelto en Bs", fund: "Aporte" };
const transferMethods = paymentMethods.filter((method) => method !== "Efectivo");

export function Cash({ user, revision, summaryTarget, onReservation }: { user: User; revision: Data; summaryTarget: HTMLDivElement | null; onReservation: (id: number) => void }) {
  const admin = user.role !== "receptionist";
  const [box, setBox] = useState<"petty" | "pub" | "reserve">("petty");
  const isReserve = box === "reserve";
  const boxLabel = isReserve ? "Caja Chica" : box === "pub" ? "Caja Pub" : "Caja del turno";
  const [view, setView] = useState("current");
  const [movementFilter, setMovementFilter] = useState<"all" | Entry["kind"]>("all");
  const [month, setMonth] = useState(today().slice(0, 7));
  const [camilo, setCamilo] = useState<CamiloEstimate | null>(null);
  const [movementKind, setMovementKind] = useState<Entry["kind"] | null>(null);
  const [voiding, setVoiding] = useState<Entry | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [notice, setNotice] = useState("");
  const [account, setAccount] = useState<"cash" | "transfer" | "usd" | "eur">("cash");
  const [transferMethod, setTransferMethod] = useState("QR");
  const method = isReserve ? "Efectivo" : transferMethod;
  const [amount, setAmount] = useState("");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [turns, setTurns] = useState<HistoricalTurn[]>([]);
  const [turnId, setTurnId] = useState("");
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingTurns, setLoadingTurns] = useState(false);
  async function loadTurns(before?: number) {
    setError("");
    setLoadingTurns(true);
    try {
      const page = await api<HistoricalTurn[]>(`/cash/turns${before ? `?before=${before}` : ""}`);
      setTurns((current) => before ? [...current, ...page] : page);
      setHasOlder(page.length === 50);
      if (!before) setTurnId(page[0] ? String(page[0].id) : "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingTurns(false);
    }
  }
  function switchView(next: string) {
    setError("");
    setView(next);
    if (next === "history") void loadTurns();
  }
  function openMovement(kind: Entry["kind"]) {
    setEditing(null);
    setError("");
    setNotice("");
    setAmount("");
    setTransferMethod(account === "cash" ? "Efectivo" : "QR");
    setMovementKind(kind);
  }
  const isPub = box === "pub";
  const [pubBalance, setPubBalance] = useState<{ cash_cents: number; transfer_cents: number; usd_cents: number; usd_value_cents: number } | null>(null);
  const [pubBalanceError, setPubBalanceError] = useState(false);
  useEffect(() => {
    if (!isPub) return;
    let active = true;
    let request = 0;
    function refresh() {
      const id = ++request;
      void api<{ cash_cents: number; transfer_cents: number; usd_cents: number; usd_value_cents: number }>("/cash/pub/summary").then((balance) => {
        if (!active || id !== request) return;
        setPubBalance(balance);
        setPubBalanceError(false);
      }).catch(() => {
        if (active && id === request) setPubBalanceError(true);
      });
    }
    refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [isPub, version, revision]);
  const [fund, setFund] = useState<ChangeFund | null>(null);
  const [deposit, setDeposit] = useState("");
  useEffect(() => {
    if (!isReserve) return;
    let active = true;
    void api<ChangeFund>("/cash/change-fund")
      .then(result => { if (active) setFund(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [isReserve, version, revision]);
  async function depositFund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await api("/cash/change-fund", { amount_cents: cents(deposit) });
      setDeposit("");
      setVersion(value => value + 1);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  const byTurn = view === "current" || view === "history";
  const path = isReserve || view === "camilo" ? false : view === "monthly" ? `/cash/monthly?month=${month}&box=${box}`
    : byTurn ? (view === "current" || turnId) && `/cash/turns/${view === "current" ? "current" : turnId}?box=${box}`
    : `/cash/daily?box=${box}`;
  useEffect(() => {
    let active = true;
    setEntries(null);
    setTurn(null);
    if (!path) return;
    void api<Entry[] | (Turn & { entries: Entry[] })>(path).then((result) => {
      if (!active) return;
      if (Array.isArray(result)) setEntries(result);
      else {
        setTurn(result);
        setEntries(result.entries);
      }
    }).catch((error) => {
      if (active) setError(error.message);
    });
    return () => { active = false; };
  }, [path, version, revision]);
  useEffect(() => {
    if (view !== "camilo") return;
    let active = true;
    setCamilo(null);
    setError("");
    void api<CamiloEstimate>(`/cash/camilo?month=${month}`).then((result) => {
      if (active) setCamilo(result);
    }).catch((error) => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [view, month, version, revision]);
  useEffect(() => {
    if (view !== "current" || !turn?.refresh_at) return;
    const timer = window.setTimeout(() => setVersion((value) => value + 1),
      Math.max(1000, Date.parse(turn.refresh_at) - Date.now() + 100));
    return () => window.clearTimeout(timer);
  }, [view, turn]);
  const base = /^\d{1,7}([.,]\d{1,2})?$/.test(amount) ? cents(amount) : 0;
  const incomeByMethod = new Map<string, number>();
  let income = 0;
  let expenses = 0;
  const foreign = account === "usd" || account === "eur";
  const currency = account === "eur" ? "EUR" : "USD";
  const foreignLabel = account === "eur" ? "Euros recibidos" : "Dólares recibidos";
  const accountEntries = entries?.filter((row) => (row.method === "Efectivo" ? "cash" : row.method === "Dólares" ? "usd" : row.method === "Euros" ? "eur" : "transfer") === account);
  for (const row of accountEntries ?? []) {
    if (row.voided) continue;
    if (row.kind === "income") {
      income += row.foreign_cents && foreign ? row.foreign_cents : row.base_cents;
      incomeByMethod.set(row.method, (incomeByMethod.get(row.method) ?? 0) + row.base_cents);
    } else {
      expenses += row.base_cents;
    }
  }
  const visibleEntries = accountEntries?.filter((row) => movementFilter === "all" || row.kind === movementFilter);
  const reserveEntries = fund?.entries.filter((row) => movementFilter === "all" || row.kind === movementFilter);
  const reserveTotal = (kind: Entry["kind"]) => fund ? money(fund.entries.reduce((sum, row) =>
    sum + (!row.voided && row.kind === kind ? row.base_cents : 0), 0)) : "—";
  const usdMoney = (amount: number) => `USD ${amountText(amount)}`;
  const foreignMoney = (amount: number) => `${currency} ${amountText(amount)}`;
  const total = (amount: number) => entries ? (foreign ? foreignMoney(amount) : money(amount)) : "—";
  function switchBox(next: typeof box) {
    if (box === next) return;
    setEntries(null);
    setError("");
    setNotice("");
    setMovementFilter("all");
    setBox(next);
    setView("current");
  }

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError("");
    try {
      await api(editing ? `/cash/${editing.id}` : "/cash", { day: values.get("day") ?? today(), detail: values.get("detail"), kind: movementKind, method, base_cents: cents(amount), cash_box: box,
        ...paymentFields(values, method) }, editing ? "PATCH" : "POST");
      form.reset();
      setAmount("");
      setAccount(method === "Efectivo" ? "cash" : "transfer");
      setMovementFilter(movementKind ?? "all");
      setMovementKind(null);
      setNotice(editing ? "Movimiento corregido." : movementKind === "expense" ? "Egreso registrado." : "Ingreso registrado.");
      setEditing(null);
      setVersion((v) => v + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function voidEntry(id: number) {
    setBusy(true);
    setError("");
    try {
      await api(`/cash/${id}/void`, {});
      setVoiding(null);
      setNotice("Movimiento anulado.");
      setVersion((v) => v + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function entryActions(row: Entry) {
    return row.source === "manual" && !row.voided && <div className="row-actions">
      <button className="text-button" disabled={busy} onClick={() => { openMovement(row.kind); setEditing(row); setAmount(amountText(row.base_cents)); setTransferMethod(row.method); }}>Editar</button>
      <button className="text-button" disabled={busy} onClick={() => { setError(""); setVoiding(row); }}>Anular</button>
    </div>;
  }

  const movementFilters = <div className="tabs ledger-tabs" role="group" aria-label="Tipo de movimiento">
    {([["all", "Todos"], ["income", "Ingresos"], ["expense", "Egresos"]] as const).map(([value, label]) =>
      <button key={value} className={movementFilter === value ? "active" : ""}
        aria-pressed={movementFilter === value} onClick={() => setMovementFilter(value)}>{label}</button>)}
  </div>;

  return <div className="form-stack cash-workspace">
    {isPub && summaryTarget && createPortal(
      <section className="panel metric-card stat pub-balance" aria-label="Resumen de Caja Pub">
        <span className="metric-icon"><Icon name="cash" size={24} /></span>
        <div className="stat-copy" aria-live="polite" aria-atomic="true">
          <span className="metric-label">Caja Pub · Saldo acumulado</span>
          <strong className="metric-value">{pubBalance && !pubBalanceError ? money(pubBalance.cash_cents + pubBalance.transfer_cents + pubBalance.usd_value_cents) : "—"}</strong>
          {pubBalanceError ? <small>Saldo no disponible</small> : pubBalance ?
            <div className="pub-balance-breakdown">
              <small>Efectivo <b>{money(pubBalance.cash_cents)}</b></small>
              <small>Transferencias <b>{money(pubBalance.transfer_cents)}</b></small>
              {!!pubBalance.usd_cents && <small>Dólares <b>{usdMoney(pubBalance.usd_cents)}</b></small>}
            </div> : <small>Consultando saldo…</small>}
        </div>
      </section>, summaryTarget)}
    <div className="tabs" aria-label="Elegir caja" role="group">
      <button className={box === "petty" ? "active" : ""} aria-pressed={box === "petty"} onClick={() => switchBox("petty")} disabled={busy}>Caja del turno</button>
      <button className={isReserve ? "active" : ""} aria-pressed={isReserve} onClick={() => switchBox("reserve")} disabled={busy}>Caja Chica</button>
      <button className={box === "pub" ? "active" : ""} aria-pressed={box === "pub"} onClick={() => switchBox("pub")} disabled={busy}>Caja Pub</button>
    </div>
    {!isPub && !isReserve && <div className="tabs" role="group" aria-label="Período de caja">
      <button className={view === "current" ? "active" : ""} aria-pressed={view === "current"} onClick={() => switchView("current")}>Mi turno</button>
      <button className={view === "history" ? "active" : ""} aria-pressed={view === "history"} onClick={() => switchView("history")}>Historial de turnos</button>
      {box === "petty" && <button className={view === "camilo" ? "active" : ""} aria-pressed={view === "camilo"}
        onClick={() => switchView("camilo")}>A/C CAMILO</button>}
      {admin && <>
        <button className={view === "daily" ? "active" : ""} aria-pressed={view === "daily"} onClick={() => switchView("daily")}>Caja diaria</button>
        <button className={view === "monthly" ? "active" : ""} aria-pressed={view === "monthly"} onClick={() => switchView("monthly")}>Cuaderno mensual</button>
      </>}
    </div>}
    {!movementKind && !voiding && <ErrorBox message={error} />}
    {notice && <p className="group-booking-summary" role="status">{notice}</p>}
    <div>
      {isReserve ? <section className="panel form-stack">
        <div className="section-toolbar">
          <h2>Caja Chica</h2>
          {fund?.initialized && <div className="row-actions">
            <button className="button primary" onClick={() => openMovement("income")} disabled={busy}><Icon name="plus" size={16} /> Registrar ingreso</button>
            <button className="button secondary" onClick={() => openMovement("expense")} disabled={busy}>Registrar egreso</button>
          </div>}
        </div>
        <section className="ledger-summary" aria-label="Resumen de Caja Chica">
          <div className="ledger-totals" aria-live="polite">
            <span>Ingresos acumulados <strong>{reserveTotal("income")}</strong></span>
            <span>Egresos acumulados <strong>{reserveTotal("expense")}</strong></span>
            <span className="ledger-net">Efectivo disponible <strong>{fund ? money(fund.balance_cents) : "—"}</strong></span>
          </div>
        </section>
        {user.role === "superadmin" && fund && !fund.initialized && <form className="row-actions" onSubmit={depositFund}>
          <label>Fondo inicial (Bs)
            <input value={deposit} onChange={event => setDeposit(event.target.value)} inputMode="decimal" required />
          </label>
          <RoundInput base={/^\d{1,7}([.,]\d{1,2})?$/.test(deposit) ? cents(deposit) : 0} setValue={setDeposit} />
          <button className="button primary compact" disabled={busy}>Registrar fondo inicial</button>
        </form>}
        {fund && !fund.initialized && user.role !== "superadmin" && <p className="quiet-state">El superadministrador debe registrar el fondo inicial para habilitar los movimientos.</p>}
        {!!fund?.entries.length && movementFilters}
        {reserveEntries?.length ? <div className="table-scroll"><table>
          <thead><tr><th>Fecha</th><th>Movimiento</th><th>Importe</th><th>Acción</th></tr></thead>
          <tbody>{reserveEntries.map(row => <tr key={`${row.source}-${row.id}`} className={row.voided ? "void-row" : row.kind === "expense" ? "ledger-expense-row" : undefined}>
            <td>{shortDate(row.day, true)}</td>
            <td><span className={`tag ledger-kind ${row.kind}`}>{row.kind === "income" ? "Ingreso" : "Egreso"}</span>
              <strong>{row.detail}</strong><small className="cell-sub">{row.author}{row.voided ? " · Anulado" : ""}</small></td>
            <td>{row.kind === "income" ? "+" : "−"}{money(row.base_cents)}</td>
            <td>{entryActions(row)}</td>
          </tr>)}</tbody>
        </table></div> : fund?.initialized && <p className="quiet-state">No hay movimientos para este filtro.</p>}
      </section> : view === "camilo" ? <section className="panel">
        <div className="section-toolbar">
          <div><h2>A/C CAMILO · Liquidación mensual</h2>
            <p className="muted">Hospedaje pagado al intermediario, por mes de registro. Importes en Bs según lo registrado por recepción.</p></div>
          <label>Mes de registro<input type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} /></label>
        </div>
        <section className="ledger-summary" aria-label="Estimado de Camilo">
          <h3>Estimado a recibir de Camilo</h3>
          <div className="ledger-totals"><span>Importe del mes <strong>{camilo ? money(camilo.estimated_cents) : "—"}</strong></span>
            <span>Reservas <strong>{camilo?.reservations.length ?? 0}</strong></span></div>
          <p>Este estimado no suma ingresos al efectivo ni a transferencias. No descuenta liquidaciones que Camilo haya enviado.</p>
        </section>
        {!camilo && !error && <p role="status">Cargando estimado…</p>}
        {camilo && !camilo.reservations.length && <p className="quiet-state">Sin hospedajes registrados por A/C CAMILO en este mes.</p>}
        {!!camilo?.reservations.length && <div className="table-scroll"><table>
          <thead><tr><th>Reserva y huésped</th><th>Estadía</th><th>Importe estimado</th></tr></thead>
          <tbody>{camilo.reservations.map((row) => <tr key={row.reservation_id}>
            <td><strong>#{row.reservation_id} · {row.guest_name}</strong><small className="cell-sub">{row.accommodation}</small>
              <button className="text-button" onClick={() => onReservation(row.reservation_id)}>Abrir hoja</button></td>
            <td>{shortDate(row.check_in, true)} → {shortDate(row.check_out, true)}</td>
            <td><strong>{money(row.amount_cents)}</strong></td>
          </tr>)}</tbody>
        </table></div>}
      </section> : <section className="panel">
        <div className="section-toolbar">
          <div>
            <h2>{boxLabel} · {isPub ? "Mi turno" : byTurn ? (turn?.id ? `Turno #${turn.id}` : view === "current" ? "Mi turno" : "Historial de turnos") : view === "monthly" ? "Cuaderno mensual" : shortDate(today())}</h2>
            <p className="muted">{box === "pub" ? "Ventas, ingresos y egresos de tu turno." : "Hospedaje, servicios e ingresos de recepción."}</p>
          </div>
          {view === "current" && !foreign && turn?.started_at && <div className="row-actions">
            <button className="button primary" onClick={() => openMovement("income")}><Icon name="plus" size={16} /> Registrar ingreso</button>
            <button type="button" className="button secondary" onClick={() => openMovement("expense")}>Registrar egreso</button>
          </div>}
          {view === "monthly" && <input type="month" aria-label="Mes del cuaderno" value={month} onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} />}
        </div>
        {view === "history" && <div className="row-actions turn-meta">
          <label>Turno<select aria-label="Turno" value={turnId} onChange={(e) => { setError(""); setTurnId(e.target.value); }} disabled={loadingTurns}>
            {!turns.length && <option value="">Sin turnos para mostrar</option>}
            {turns.map((item) => <option value={item.id} key={item.id}>
              #{item.id} · {item.author} · {item.started_at && localDateTime(item.started_at)}{outsideSchedule(item) ? " · Fuera de horario" : ""}
            </option>)}
          </select></label>
          {hasOlder && <button className="button secondary" disabled={loadingTurns}
            onClick={() => void loadTurns(turns.at(-1)?.id)}>Ver turnos anteriores</button>}
        </div>}
        {turn?.started_at && turn.expires_at && <p className="muted turn-meta">
          {turn.author} · {outsideSchedule(turn) ? "Fuera de horario · " : ""}
          {localDateTime(turn.started_at)} → {localDateTime(turn.ended_at ?? turn.expires_at)}
          {turn.id === null ? " · Aún sin movimientos" : turn.ended_at ? " · Cerrado" : ""}
        </p>}
        {view === "current" && turn && !turn.started_at && <p className="muted turn-meta">El turno de este horario ya cerró. Revisa el horario en Turnos.</p>}
        {!!turn?.departures?.length && <section className="ledger-summary" aria-label="Salidas del turno">
          <h3>Salidas del turno</h3>
          <ul className="summary-places">{turn.departures.map((departure) => <li key={departure.reservation_id}>
            <button type="button" className="text-button" onClick={() => onReservation(departure.reservation_id)}>
              {departure.guest_name} · Reserva #{departure.reservation_id}
            </button>
            <span>{departure.automatic ? "Automática" : "Manual"} · Prevista {localDateTime(departure.scheduled_at)}
              {" · Registrada "}{localDateTime(departure.recorded_at)}</span>
          </li>)}</ul>
        </section>}
        <div className="tabs ledger-tabs" role="group" aria-label="Cuenta por medio de pago">
          <button className={account === "cash" ? "active" : ""} aria-pressed={account === "cash"}
            onClick={() => setAccount("cash")} disabled={busy}>Efectivo</button>
          <button className={account === "transfer" ? "active" : ""} aria-pressed={account === "transfer"}
            onClick={() => setAccount("transfer")} disabled={busy}>Transferencia</button>
          <button className={account === "usd" ? "active" : ""} aria-pressed={account === "usd"}
            onClick={() => setAccount("usd")} disabled={busy}>Dólares</button>
          <button className={account === "eur" ? "active" : ""} aria-pressed={account === "eur"}
            onClick={() => setAccount("eur")} disabled={busy}>Euros</button>
        </div>
        <section className={`ledger-summary${account === "transfer" ? " ledger-other" : ""}`} aria-label={account === "cash" ? "Efectivo en caja" : foreign ? foreignLabel : "Transferencia"}>
          <h3>{account === "cash" ? "Efectivo en caja" : foreign ? foreignLabel : "Transferencia"}</h3>
          <div className="ledger-totals">
            <span>Ingresos <strong>{total(income)}</strong></span>
            <button type="button" className="ledger-expenses cash-expense-link" aria-pressed={movementFilter === "expense"}
              onClick={() => setMovementFilter(movementFilter === "expense" ? "all" : "expense")}>
              Egresos <strong>{total(expenses)}</strong>
            </button>
            <span className="ledger-net">{isPub ? "Neto del turno" : "Neto del período"} <strong>{total(income - expenses)}</strong></span>
          </div>
          {!isPub && account === "cash" && byTurn && <p className="muted">Saldo inicial del turno · {money(0)}</p>}
          {account === "transfer" && <p className="muted">
            {transferMethods.map((medium) => `${medium} ${total(incomeByMethod.get(medium) ?? 0)}`).join(" · ")}
            {" · Ingresos por medio al importe base"}
          </p>}
        </section>
        {movementFilters}
        {movementFilter === "expense" && <div className="cash-expense-heading">
          <h3>{isPub ? "Egresos del turno" : "Egresos del período"}</h3>
          <span>{accountEntries?.filter((row) => row.kind === "expense" && !row.voided).length ?? 0} vigentes · {total(expenses)}</span>
        </div>}
        {!entries && !error && <p className="quiet-state" role="status">Cargando movimientos…</p>}
        {visibleEntries?.length === 0 && <p className="quiet-state">{accountEntries?.length ? "No hay movimientos de este tipo." : "Aún no hay movimientos en esta cuenta."}</p>}
        {!!visibleEntries?.length && <div className="table-scroll">
          <table>
            <thead><tr><th>Fecha</th><th>Concepto</th><th>Medio</th><th>{foreign ? foreignLabel : "Importe base"}</th><th>Acción</th></tr></thead>
            <tbody>{visibleEntries.map((row) => <tr key={`${row.source}-${row.id}`} className={row.voided ? "void-row" : row.kind === "expense" ? "ledger-expense-row" : undefined}>
              <td>{shortDate(row.day, byTurn)}{row.recorded_at && <small className="cell-sub">Registro {localDateTime(row.recorded_at)}</small>}</td>
              <td><span className={`tag ledger-kind ${row.kind}`}>{row.kind === "expense" ? "Egreso" : "Ingreso"}</span>
                <strong>{row.detail}</strong>{row.accommodation && <small className="cell-sub"><strong>{row.accommodation}</strong></small>}<small className="cell-sub">
                  {sources[row.source]}
                  {" · "}{row.author}{row.voided ? " · Anulado" : ""}</small>
                {row.reservation_id && <button className="text-button" onClick={() => onReservation(row.reservation_id!)}>Abrir hoja</button>}</td>
              <td>{row.method}</td>
              <td><strong>{row.kind === "expense" ? "−" : "+"}{foreign ? foreignMoney(row.foreign_cents ?? 0) : money(row.base_cents)}</strong>
                {foreign && <small className="cell-sub">1 {currency} = {row.scaled_rate / 10000} Bs · Equivalente {money(row.converted_cents)}
                  {row.agreed_cents !== null && ` · Acordado ${money(row.agreed_cents)}`}<br />
                  Abono {money(row.base_cents)} · Cambio {money(row.change_cents)}
                  {row.change_box && (row.change_box === "pub" ? " de Caja Pub" : row.change_box === "reserve" ? " de Caja Chica" : " del turno")}</small>}
                {row.surcharge_cents > 0 && <small className="cell-sub">
                  {row.method === "Tarjeta" ? "Comisión descontada" : "Recargo histórico"} {money(row.surcharge_cents)}
                </small>}
              </td>
              <td>{entryActions(row)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>}
      {movementKind && <Modal title={`${editing ? "Corregir movimiento" : movementKind === "expense" ? "Registrar egreso" : "Registrar ingreso"} · ${boxLabel}`}
        className="cash-dialog" onClose={() => { if (!busy) { setError(""); setMovementKind(null); } }}>
        <ErrorBox message={error} />
        <form className="form-stack" onSubmit={record}>
          {(admin || editing) && <label>Fecha<input type="date" name="day" defaultValue={editing?.day ?? today()} max={isReserve ? today() : undefined} required /></label>}
          <label>Concepto<input name="detail" defaultValue={editing?.detail} placeholder="Ej. Compra de insumos" maxLength={160} required /></label>
          <label>Importe base (Bs)<input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" pattern="[0-9]{1,7}([.,][0-9]{1,2})?" required /></label>
          {isReserve ? <p className="muted">Efectivo en bolivianos</p> : <label>Medio de pago<select value={method} onChange={(e) => setTransferMethod(e.target.value)}>
            {paymentMethods.map((item) => <option key={item}>{item}</option>)}
          </select></label>}
          <PaymentOptions base={base} method={movementKind === "income" ? method : ""} setAmount={setAmount}
            previousFee={editing?.method === "Tarjeta" && editing.base_cents === base ? editing.surcharge_cents : undefined} />
          <div className="modal-actions">
            <button className="button secondary" type="button" disabled={busy} onClick={() => { setError(""); setMovementKind(null); }}>Cancelar</button>
            <button className="button primary" disabled={busy || !base}>{editing ? "Guardar corrección" : movementKind === "expense" ? "Guardar egreso" : "Guardar ingreso"}</button>
          </div>
        </form>
      </Modal>}
      {voiding && <Modal title="Anular movimiento" className="cash-dialog"
        onClose={() => { if (!busy) { setVoiding(null); setError(""); } }}>
        <div className="form-stack">
          <ErrorBox message={error} />
          <p><strong>{voiding.detail}</strong> · {money(voiding.base_cents)}</p>
          <p className="muted">El movimiento quedará visible como anulado en el historial.</p>
          <div className="modal-actions">
            <button className="button secondary" disabled={busy} onClick={() => { setVoiding(null); setError(""); }}>Cancelar</button>
            <button className="button primary" disabled={busy} onClick={() => void voidEntry(voiding.id)}>Confirmar anulación</button>
          </div>
        </div>
      </Modal>}
    </div>
  </div>;
}
