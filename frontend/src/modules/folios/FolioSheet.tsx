import { useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorBox, Icon, Modal } from "../../components/UI";
import { addDays, api, daysBetween, shortDate, statusNames, today } from "../../lib/api";
import { cents, money, amountText as formatAmount, foreignPaymentMethods, paymentMethods, lodgingPaymentMethods } from "../../lib/money";
import { holdsRooms, paxOn } from "../../lib/lodging";
import { folioLocations, type OpenRoom } from "../../lib/privateRooms";
import { RoomLink } from "./RoomAccounts";
import { PaymentOptions, paymentFields } from "../../components/PaymentOptions";
import { RoundInput } from "../../components/Rounding";
import { ReservationStaff } from "../reservations/ReservationStaff";
import type { Data, Folio, FolioEntry, Payment, StayPayment } from "../../lib/types";

type Refund = { id: number; day: string; payment_id: number; amount_cents: number; folio_cents: number; reason: string; method: string; author: string };
type FolioDetails = { entries: FolioEntry[]; stay_payments: StayPayment[]; refunds: Refund[] };

function serviceFields(row: FolioEntry) {
  return { day: row.day, service: row.service, detail: row.detail, total_cents: row.base_total_cents ?? row.total_cents };
}

export function FolioSheet({
  folio,
  data,
  onClose,
  onSaved,
  onRoom,
}: {
  folio: Folio;
  data: Data;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onRoom: OpenRoom;
}) {
  const [details, setDetails] = useState<FolioDetails | null>(null);
  const entries = details?.entries;
  const [payment, setPayment] = useState<FolioEntry | null>(null);
  const [editing, setEditing] = useState<{ payment: Payment; group: boolean; balance: number } | null>(null);
  const [refunding, setRefunding] = useState<{ payment: Payment; group: boolean } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("Efectivo");
  const [amountText, setAmountText] = useState("");
  const [refundText, setRefundText] = useState("");
  const [voiding, setVoiding] = useState<number | null>(null);
  const [removing, setRemoving] = useState<FolioEntry | null>(null);
  const [onlyDue, setOnlyDue] = useState(false);
  const [serviceForm, setServiceForm] = useState<FolioEntry | "new" | null>(null);
  const editingService = serviceForm && serviceForm !== "new" ? serviceForm : null;
  const [payStay, setPayStay] = useState(false);
  const [payFullStay, setPayFullStay] = useState(false);
  const [showRate, setShowRate] = useState(false);
  const [notice, setNotice] = useState("");
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const chargesHeading = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/folios/${folio.id}`;
  useEffect(() => {
    api<FolioDetails>(path)
      .then(setDetails)
      .catch((error) => setError(error.message));
  }, [path]);
  const reservation = data.reservations.find(
    (r) => r.id === folio.reservation_id,
  );
  const linked = reservation?.partial_stays ?? [];
  const day = today();
  const places = folioLocations(folio, reservation, data.rooms);
  const locations = places.map(({ room, units }) => {
    const pax = reservation?.room_assignments.find((item) => item.room_id === room.id)?.pax;
    const shared = reservation?.private_stays.find((s) => s.shared && s.room_id === room.id);
    const detail = room.type === "dorm" ? units.map((unit) => unit.label).join(", ")
      : shared ? `Compartida desde el ${shortDate(shared.starts_on)}` : pax ? `${pax} PAX` : units[0]?.label;
    return [room.name, detail].filter(Boolean).join(" · ");
  });
  const addedPax = folio.guest_id === null ? reservation?.added_guests.filter((guest) => folio.assigned_room_id === null ||
    data.rooms.some((room) => room.id === folio.assigned_room_id && room.units.some((unit) => unit.id === guest.unit_id))).length ?? 0 : 0;
  const total = (key: "paid_cents" | "balance_cents" | "total_cents") =>
    (entries ?? []).reduce((sum, row) => sum + row[key], 0);
  async function save(endpoint: string, body: () => unknown, done: () => void, method = "POST", feedback = "Cambios guardados.") {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    let committed = false;
    try {
      await api(path + endpoint, body(), method);
      committed = true;
      done();
      setDetails(await api<FolioDetails>(path));
      setNotice(feedback);
      await onSaved();
    } catch (error) {
      setError(committed ? "El movimiento se guardó. Vuelve a abrir la hoja para actualizarla." : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submitService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void save(
      editingService ? `/services/${editingService.service_id}` : "/services",
      () => ({
        day: values.get("day"),
        service: values.get("service"),
        detail: values.get("detail"),
        total_cents: cents(String(values.get("total"))),
        expected: editingService ? serviceFields(editingService) : undefined,
      }),
      () => setServiceForm(null),
      editingService ? "PATCH" : "POST",
      editingService ? "Servicio actualizado." : "Servicio agregado.",
    );
  }
  function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!payment && !editing && !payStay) return;
    const values = new FormData(event.currentTarget);
    void save(
      editing ? paymentPath(editing.payment, editing.group) : payStay ? "/stay-payments" : "/payments",
      () => ({
        lodging_day: payment?.lodging_day,
        service_id: payment?.service_id,
        day: values.get("day"),
        ...paymentFields(values, paymentMethod),
        method: values.get("method"),
        amount_cents: cents(String(values.get("amount"))),
        expected_balance_cents: payStay ? stayBalance : undefined,
        scope: payStay ? "folio" : undefined,
        full_stay: payStay && payFullStay ? true : undefined,
        expected_method: editing?.payment.method,
      }),
      closePayment,
      editing ? "PATCH" : "POST",
      editing ? "Abono corregido. Caja ya refleja el cambio." : "Abono registrado.",
    );
  }
  function paymentPath(payment: Payment, group: boolean) {
    return `/${group ? "stay-payments" : "payments"}/${payment.id}`;
  }
  function closePayment() {
    setError("");
    setShowRate(false);
    setPayStay(false);
    setPayFullStay(false);
    setEditing(null);
    setPayment(null);
    setVoiding(null);
    setRefunding(null);
    setServiceForm(null);
    setRemoving(null);
  }
  function submitRefund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!refunding) return;
    const fields = new FormData(event.currentTarget);
    void save(paymentPath(refunding.payment, refunding.group) + "/refunds", () => ({
      amount_cents: cents(String(fields.get("amount"))),
      reason: fields.get("reason"),
    }), closePayment, "POST", "Reembolso registrado. Se actualizó el saldo de la hoja.");
  }
  function paymentActions(record: Payment, balance: number, group = false) {
    if (record.voided || record.retained_cents <= 0) return null;
    const canCorrect = record.retained_cents === record.amount_cents;
    return (
      <div className="row-actions">
        {canCorrect && !record.charge_adjustment_cents && <button
          type="button" className="button secondary compact" disabled={busy}
          onClick={() => {
            closePayment();
            setEditing({ payment: record, group, balance: balance + record.amount_cents });
            setPaymentMethod(record.method);
            setAmountText(formatAmount(record.amount_cents));
          }}>
          <Icon name="pencil" size={15} /> Editar abono
        </button>}
        {record.method !== "A/C CAMILO" && <button type="button" className="button secondary compact" disabled={busy}
          onClick={() => { closePayment(); setRefundText(""); setRefunding({ payment: record, group }); }}>Reembolsar</button>}
        {!!record.charge_adjustment_cents && <small>Redondeo del cargo · {money(record.charge_adjustment_cents)}</small>}
        {!canCorrect && <small>Este abono ya tiene reembolsos.</small>}
        {canCorrect && <button type="button" className="text-button" disabled={busy}
          onClick={() => {
            if (voiding === record.id)
              void save(paymentPath(record, group) + "/void", () => ({}), closePayment);
            else setVoiding(record.id);
          }}>
          {voiding === record.id ? "Confirmar anulación" : "Anular abono"}
        </button>}
      </div>
    );
  }
  const cancelled = folio.status === "cancelled";
  const base = /^\d{1,9}([.,]\d{1,2})?$/.test(amountText) ? cents(amountText) : 0;
  const refundAmount = /^\d{1,9}([.,]\d{1,2})?$/.test(refundText) ? cents(refundText) : 0;
  const balance = total("balance_cents");
  const camiloTotal = entries?.reduce((sum, row) => sum + row.camilo_cents, 0) ?? 0;
  const stayBalance = entries?.reduce((sum, row) => sum + (row.lodging_day ? row.balance_cents : 0), 0) ?? 0;
  const arrival = folio.joined_on ?? folio.check_in;
  const nights = daysBetween(arrival, folio.check_out);
  const dueCount = entries?.filter((row) => row.balance_cents > 0).length ?? 0;
  const visibleEntries = onlyDue ? entries?.filter((row) => row.balance_cents > 0) : entries;
  const hasHistory = !!(details?.stay_payments.length || details?.refunds.length);
  return (
    <Modal title={`Hoja de consumo #${folio.id}`} onClose={onClose} wide className="folio-dialog">
      {reservation && holdsRooms(reservation) && places.filter(({ room }) => reservation.private_stays.some((s) =>
        s.room_id === room.id && s.starts_on <= day && day < s.ends_on)).map(({ room }) =>
        <RoomLink key={room.id} data={data} room={room} day={day} onRoom={onRoom} sharedOnly disabled={busy} />)}
      <div className="folio-header">
        <div className="folio-identity">
          <span className={`tag ${folio.status}`}>{statusNames[folio.status]}</span>
          <h3>{folio.title}</h3>
          <p>Reserva #{folio.reservation_id} · {folio.platform_name} · {folio.assigned_room_id !== null ? "Cuenta por habitación" : folio.folio_mode === "shared" ? "Cuenta conjunta" : "Cuenta individual"}</p>
          {folio.assigned_room_id !== null && <p>Titular de la reserva · {folio.guest_name}</p>}
          <p>{locations.join(" / ") || folio.room_name || "Habitación sin asignar"}</p>
          <p>{shortDate(arrival, true)} → {shortDate(folio.check_out, true)} · {nights} {nights === 1 ? "noche" : "noches"} · {folio.guest_id ? 1
            : linked.length && reservation ? paxOn(reservation, day) : (folio.room_pax ?? folio.pax) + addedPax} PAX en esta cuenta</p>
          {linked.map((split) => <p key={split.child_id}>Reserva vinculada #{split.source_id === folio.reservation_id ? split.child_id : split.source_id} · Desde el {shortDate(split.day)}</p>)}
          {folio.arrival_time && <p>Llegada prevista · {folio.arrival_time}</p>}
        </div>
        {entries && <dl className="folio-summary" aria-label="Resumen de la cuenta">
          <div><dt>Total de cargos</dt><dd>{money(total("total_cents"))}</dd></div>
          <div><dt>{camiloTotal > 0 ? "Abonos y cobertura" : "Abonos registrados"}</dt><dd>{money(total("paid_cents"))}</dd></div>
          {camiloTotal > 0 && <div><dt>A/C CAMILO · Hospedaje</dt><dd>{money(camiloTotal)}</dd></div>}
          {(balance > 0 || !camiloTotal) && <div className={balance > 0 ? "folio-balance-due" : ""}>
            <dt>{balance > 0 ? "Saldo pendiente" : "Saldo"}</dt><dd>{money(balance)}</dd>
          </div>}
        </dl>}
      </div>
      {reservation && <details className="folio-staff">
        <summary>Responsables de la estadía</summary>
        <ReservationStaff reservation={reservation} />
      </details>}
      {folio.nightly_cents === null && !folio.joined_on && (
        <p className="form-note">
          Registra la tarifa en la reserva para que aparezcan las noches de
          hospedaje.
        </p>
      )}
      {!refunding && !payment && !editing && !payStay && !removing && !serviceForm && <ErrorBox message={error} />}
      <p className="folio-feedback" role="status">{notice}</p>
      {removing && <Modal title={removing.pub_charge ? "Eliminar consumo del Pub" : "Eliminar servicio"} className="folio-payment-dialog"
        onClose={() => { if (!busy) closePayment(); }}>
        <form className="form-stack" onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          void save(`/services/${removing.service_id}/void`, () => ({ reason: values.get("reason"), expected: serviceFields(removing) }),
            () => { setRemoving(null); requestAnimationFrame(() => chargesHeading.current?.focus()); }, "POST",
            removing.pub_charge ? "Consumo eliminado. Las unidades volvieron al stock del Pub." : "Servicio eliminado del saldo de la hoja.");
        }}>
          <ErrorBox message={error} />
          <p className="folio-operation-summary"><strong>{removing.service} · {money(removing.total_cents)}</strong>
            <span>{shortDate(removing.day, true)} · {removing.detail}</span></p>
          <p>El saldo de la hoja pasará de <strong>{money(balance)}</strong> a <strong>{money(balance - removing.balance_cents)}</strong>.
            {removing.pub_charge ? " Las unidades volverán al stock del Pub." : ""}</p>
          <label>Motivo<input name="reason" maxLength={160} required autoFocus /></label>
          <div className="modal-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={closePayment}>Cancelar</button>
            <button className="button folio-delete-confirm" disabled={busy}><Icon name="trash" size={16} /> Confirmar eliminación</button>
          </div>
        </form>
      </Modal>}
      {!entries && !error && <p role="status">Cargando movimientos…</p>}
      {entries && (
        <section className="folio-movements">
          <div className="folio-toolbar-main">
            <div>
              <h3 tabIndex={-1} ref={chargesHeading}>Detalle de cargos</h3>
              <div className="folio-filters" role="group" aria-label="Filtrar cargos">
                <button type="button" aria-pressed={!onlyDue} onClick={() => setOnlyDue(false)}>Todos ({entries.length})</button>
                <button type="button" aria-pressed={onlyDue} onClick={() => setOnlyDue(true)}>Con saldo ({dueCount})</button>
              </div>
            </div>
            <div className="folio-toolbar-actions">
              {!cancelled && stayBalance > 0 && <button type="button" className="button primary compact" disabled={busy}
                onClick={() => {
                  closePayment();
                  setPayStay(true);
                  setPayFullStay(true);
                  setAmountText(formatAmount(stayBalance));
                  setPaymentMethod("");
                }}><Icon name="cash" size={16} /> Pagar estadía completa</button>}
              {!cancelled && reservation && !folio.joined_on && <button type="button" className="button secondary compact"
                disabled={busy} aria-expanded={showRate} onClick={() => { const open = !showRate; closePayment(); setShowRate(open); }}>
                {folio.assigned_room_id !== null ? "Ajustar tarifa del grupo" : "Ajustar tarifa de hospedaje"}
              </button>}
              {hasHistory && <button type="button" className="button secondary compact"
                onClick={() => historyHeading.current?.focus()}>Cobros y reembolsos</button>}
              {!cancelled && !!reservation?.room_assignments.length && stayBalance > 0 &&
                <button type="button" className="button secondary compact" disabled={busy} aria-expanded={payStay}
                  onClick={() => {
                    const open = !payStay;
                    closePayment();
                    setPayStay(open);
                    setAmountText("");
                    setPaymentMethod("");
                  }}>
                  {folio.status === "pending" || folio.status === "confirmed" ? "Registrar adelanto" : "Abonar hospedaje"}
                </button>}
              {!cancelled && <button type="button" className="button secondary compact" aria-haspopup="dialog"
                disabled={busy} onClick={() => { closePayment(); setServiceForm("new"); }}>
                <Icon name="plus" size={16} /> Agregar servicio
              </button>}
            </div>
          </div>
          {showRate && reservation && <form className="form-stack folio-form" onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            void save("/lodging-rate", () => ({
              start: values.get("start"), end: values.get("end"),
              nightly_cents: cents(String(values.get("rate"))), expected_rates: reservation.night_rates,
              expected_base: reservation.nightly_cents,
            }), closePayment, "PATCH");
          }}>
            <h3>Ajustar tarifa de hospedaje</h3>
            <p>Los abonos se conservan y el ajuste termina antes del último día del rango.
              {folio.assigned_room_id !== null ? " La tarifa se reparte entre todas las hojas del grupo según sus tarifas base."
                : " En cuentas individuales, la tarifa total se reparte entre las hojas originales."}</p>
            <div className="form-grid">
              <label>Desde la noche del<input type="date" name="start" min={folio.check_in} max={addDays(folio.check_out, -1)}
                defaultValue={reservation.moves.at(-1)?.day ?? folio.check_in} required /></label>
              <label>Hasta el día (excluido)<input type="date" name="end" min={addDays(folio.check_in, 1)}
                max={folio.check_out} defaultValue={folio.check_out} required /></label>
              <label>Tarifa total por noche (Bs)<input name="rate" inputMode="decimal"
                pattern="[0-9]{1,7}([.,][0-9]{1,2})?" required /></label>
            </div>
            <div className="modal-actions">
              <button type="button" className="button secondary" disabled={busy} onClick={closePayment}>Cancelar</button>
              <button className="button primary" disabled={busy}>Guardar tarifa</button>
            </div>
          </form>}
          {refunding && <Modal title="Registrar reembolso" className="folio-payment-dialog"
            onClose={() => { if (!busy) closePayment(); }}>
            <form className="form-stack" onSubmit={submitRefund}>
            <ErrorBox message={error} />
            <p className="folio-operation-summary"><strong>Disponible para devolver {money(refunding.payment.retained_cents)}</strong>
              <span>Abono del {shortDate(refunding.payment.day, true)} · Devolución por {foreignPaymentMethods.includes(refunding.payment.method) ? "efectivo en Bs" : refunding.payment.method}</span>
            </p>
            {refunding.group && <p>La devolución se aplica desde las últimas partidas del cobro de estadía.</p>}
            <div className="form-grid">
              <label>Importe a devolver (Bs)<input name="amount" inputMode="decimal" pattern="[0-9]{1,9}([.,][0-9]{1,2})?"
                value={refundText} onChange={(e) => setRefundText(e.target.value)} required autoFocus /></label>
              <label>Motivo<input name="reason" maxLength={160} required /></label>
            </div>
            <button type="button" className="button secondary compact" disabled={busy}
              onClick={() => setRefundText(formatAmount(refunding.payment.retained_cents))}>Usar importe completo</button>
            <RoundInput base={refundAmount} label="Redondear devolución" max={refunding.payment.retained_cents} setValue={setRefundText} />
            {refundAmount > refunding.payment.retained_cents && <ErrorBox message="El importe supera lo disponible para devolver." />}
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={closePayment} disabled={busy}>Cancelar</button>
              <button className="button primary" disabled={busy || !refundAmount || refundAmount > refunding.payment.retained_cents}>Registrar reembolso</button>
            </div>
            </form>
          </Modal>}
          {(payment || editing || payStay) && (
            <Modal title={editing ? "Editar abono" : payFullStay ? "Pagar estadía completa" : "Registrar abono"} className="folio-payment-dialog"
              onClose={() => { if (!busy) closePayment(); }}>
            <form
              key={editing ? `edit-${editing.payment.id}` : payStay ? "stay" : payment?.lodging_day ?? payment?.service_id}
              className="form-stack"
              onSubmit={submitPayment}
            >
              <ErrorBox message={error} />
              <p className="folio-operation-summary">
                <strong>{editing ? `Abono registrado · ${money(editing.payment.amount_cents)}` : `Saldo pendiente · ${money(payment?.balance_cents ?? stayBalance)}`}</strong>
                <span>{editing ? `${editing.payment.method} · ${shortDate(editing.payment.day, true)}`
                  : payment ? `${payment.service} · ${shortDate(payment.day, true)}` : `${nights} ${nights === 1 ? "noche" : "noches"} · ${folio.assigned_room_id !== null ? "Hospedaje de esta habitación" : folio.folio_mode === "individual" ? "Hospedaje de esta cuenta individual" : "Hospedaje de la cuenta conjunta"}`}</span>
              </p>
              {payFullStay && <p>Incluye el saldo de todas las noches de esta hoja y descuenta los abonos anteriores. Los servicios y consumos se pagan por separado.</p>}
              {editing?.group && <p>La corrección se aplica a todas las hojas vinculadas al cobro.</p>}
              <div className="form-grid">
                <label>
                  Fecha del abono
                  <input name="day" type="date" defaultValue={editing?.payment.day ?? today()} required />
                </label>
                <label>
                  {payFullStay ? "Saldo original (Bs)" : "Importe del abono (Bs)"}
                  <input
                    name="amount"
                    inputMode="decimal"
                    pattern={editing?.group || payStay ? "[0-9]{1,9}([.,][0-9]{1,2})?" : "[0-9]{1,7}([.,][0-9]{1,2})?"}
                    value={amountText}
                    readOnly={payFullStay}
                    onChange={(event) => setAmountText(event.target.value)}
                    required
                    autoFocus
                  />
                </label>
                <label>
                  Medio de pago
                  <select name="method" value={paymentMethod} required onChange={(event) => setPaymentMethod(event.target.value)}>
                    <option value="" disabled>Selecciona cómo se pagó</option>
                    {(payment?.service_id || editing?.payment.service_id ? [...paymentMethods, ...foreignPaymentMethods] : lodgingPaymentMethods).map(
                      (method) => (
                        <option key={method}>{method}</option>
                      ),
                    )}
                  </select>
                </label>
              </div>
              {payStay && !payFullStay && !editing && <div className="row-actions">
                <button type="button" className="button secondary compact" disabled={busy}
                  onClick={() => setAmountText(formatAmount(stayBalance))}>Usar saldo completo</button>
              </div>}
              {!editing && base > (payment?.balance_cents ?? stayBalance) && <ErrorBox message="El importe supera el saldo pendiente." />}
              {!editing && base > 0 && base <= (payment?.balance_cents ?? stayBalance) && <p>
                {foreignPaymentMethods.includes(paymentMethod) ? "Saldo al cubrir el importe indicado" : "Saldo después del abono"} · <strong>{money((payment?.balance_cents ?? stayBalance) - base)}</strong>
              </p>}
              <PaymentOptions method={paymentMethod} base={base} replacing={editing?.payment.id}
                previousFee={editing?.payment.method === "Tarjeta" && editing.payment.amount_cents === base
                  ? editing.payment.surcharge_cents : undefined}
                balance={editing?.balance ?? payment?.balance_cents ?? stayBalance} setAmount={setAmountText} />
              <div className="modal-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={closePayment} disabled={busy}
                >
                  Cancelar
                </button>
                <button className="button primary" disabled={busy || !base || !paymentMethod || (!editing && base > (payment?.balance_cents ?? stayBalance))}>
                  {editing ? "Guardar corrección" : payFullStay ? "Confirmar pago de estadía" : "Registrar abono"}
                </button>
              </div>
            </form>
            </Modal>
          )}
          {serviceForm && <Modal title={editingService ? "Editar servicio" : "Agregar servicio"} className="folio-payment-dialog"
            onClose={() => { if (!busy) closePayment(); }}>
            <form className="form-stack" onSubmit={submitService}>
              <ErrorBox message={error} />
              {editingService && editingService.paid_cents > 0 && <p className="form-note">Ya se abonaron {money(editingService.paid_cents)} a este servicio.</p>}
              <div className="form-grid">
                <label>
                  Fecha del servicio
                  <input name="day" type="date" defaultValue={editingService?.day ?? today()} required />
                </label>
                <label>
                  Servicio
                  <input
                    name="service"
                    defaultValue={editingService?.service}
                    placeholder="Ej. Lavandería"
                    maxLength={80}
                    required
                    autoFocus
                  />
                </label>
                <label>
                  Detalle
                  <input name="detail" maxLength={500} defaultValue={editingService?.detail} required />
                </label>
                <label>
                  Total (Bs)
                  <input
                    name="total"
                    defaultValue={editingService ? (serviceFields(editingService).total_cents / 100).toFixed(2) : undefined}
                    inputMode="decimal"
                    pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
                    required
                  />
                </label>
              </div>
              <div className="modal-actions">
                <button type="button" className="button secondary" onClick={closePayment} disabled={busy}>Cancelar</button>
                <button className="button primary" disabled={busy}>{editingService ? "Guardar cambios" : "Registrar servicio"}</button>
              </div>
            </form>
          </Modal>}
          {!entries.length ? <p className="muted">Aún no hay cargos en esta hoja.</p> :
          !visibleEntries?.length ? <p className="muted">Todos los cargos están al día.</p> :
          <table className="folio-table" role="table" aria-label="Cargos de la hoja">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Servicio y fecha</th>
                <th role="columnheader" scope="col">Total</th>
                <th role="columnheader" scope="col">Abonado</th>
                <th role="columnheader" scope="col">Saldo</th>
                <th role="columnheader" scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {visibleEntries.map((row) => {
                const cashiers = row.cashiers;
                const context = `${row.service} del ${shortDate(row.day, true)}`;
                const abonar = !cancelled && row.balance_cents > 0 && <button type="button" className="folio-row-action"
                  disabled={busy} aria-label={`Abonar ${context}`} onClick={() => {
                    closePayment();
                    setPayment(row);
                    setAmountText(formatAmount(row.balance_cents));
                    setPaymentMethod("");
                  }}><Icon name="cash" size={17} /> Abonar</button>;
                return <tr role="row" key={row.lodging_day ?? row.service_id}>
                  <td role="cell" className="folio-charge-name">
                    <strong>{row.service}</strong>
                    <small className="cell-sub">{shortDate(row.day, true)} · {row.detail}</small>
                    {row.author && <small className="cell-sub">Registró {row.author}</small>}
                    {!!cashiers.length && <small className="cell-sub">Cobró {cashiers.join(", ")}</small>}
                  </td>
                  <td role="cell" className="folio-amount" data-label="Total">{money(row.total_cents)}</td>
                  <td role="cell" className="folio-amount" data-label="Abonado">
                    {money(row.paid_cents)}
                    {!!row.stay_paid_cents && <small className="cell-sub">Incluido en cobro de estadía</small>}
                    {!!row.split_credit_cents && <small className="cell-sub">
                      {row.split_credit_cents > 0 ? "Abono recibido de hoja vinculada" : "Abono aplicado a hoja vinculada"} · {money(Math.abs(row.split_credit_cents))}
                    </small>}
                  </td>
                  <td role="cell" className={`folio-amount${row.balance_cents > 0 ? " folio-row-due" : ""}`} data-label="Saldo">
                    <strong>{row.balance_cents === 0 && row.camilo_cents > 0 ? "A/C CAMILO" : money(row.balance_cents)}</strong>
                    <small className="cell-sub">{row.balance_cents > 0 ? "Pendiente de pago" : row.camilo_cents > 0 ? "Hospedaje cubierto" : row.total_cents === 0 ? "Sin cargo" : "Pagado"}</small>
                  </td>
                  <td role="cell" className="folio-charge-actions">
                    {row.service_id !== null ? <details className="folio-service-actions">
                      <summary aria-label={`Acciones de ${context}`}>Acciones <Icon name="chevron" size={15} /></summary>
                      <div className="folio-action-list">
                        {!row.pub_charge && !cancelled && <button type="button" className="folio-row-action" disabled={busy}
                          onClick={() => { closePayment(); setServiceForm(row); }}><Icon name="pencil" size={17} /> Editar</button>}
                        {abonar}
                        <button type="button" className="folio-row-action danger" disabled={busy || row.paid_cents > 0}
                          onClick={() => { closePayment(); setRemoving(row); }}><Icon name="trash" size={17} /> Eliminar</button>
                      </div>
                      {row.paid_cents > 0 && <small className="cell-sub">Para eliminar este cargo, abre «Gestionar abonos» y reembolsa o anula lo abonado.</small>}
                    </details> : abonar}
                    {row.payments.length > 0 && (
                      <details className="payment-history">
                        <summary>Gestionar abonos ({row.payments.length})</summary>
                        {row.payments.map((p) => (
                          <div key={p.id} className="folio-payment-item">
                            <strong>{money(p.amount_cents)} · {p.method}</strong>
                            <p>{shortDate(p.day, true)} · {p.author}
                            {p.surcharge_cents > 0 && ` · ${p.method === "Tarjeta" ? "Comisión descontada" : "Recargo histórico"} ${money(p.surcharge_cents)} · Cobrado ${money(p.amount_cents + p.surcharge_cents)}`}
                            {p.voided ? " · Anulado" : ""}
                            {p.retained_cents < p.amount_cents && ` · Reembolsado ${money(p.amount_cents - p.retained_cents)}`}</p>
                            {paymentActions(p, row.balance_cents)}
                          </div>
                        ))}
                      </details>
                    )}
                  </td>
                </tr>;
              })}
            </tbody>
          </table>}
        </section>
      )}
      {hasHistory && <section className="folio-history">
        <h3 tabIndex={-1} ref={historyHeading}>Cobros de estadía y reembolsos</h3>
        {!!details?.stay_payments.length && <div className="folio-history-group">
          <h4>Cobros de estadía</h4>
          {details.stay_payments.map((record) => <article key={record.id} className="folio-history-item">
            <strong>{money(record.amount_cents)} · {record.method}</strong>
            <p>{shortDate(record.day)} · {record.method === "A/C CAMILO" ? "Registrado por" : "Cobrado por"} <strong>{record.author}</strong>{record.voided ? " · Anulado" : ""}</p>
            {record.retained_cents < record.amount_cents && <p>Reembolsado {money(record.amount_cents - record.retained_cents)}</p>}
            {record.folio_cents !== record.amount_cents && <p>Aplicado a esta hoja {money(record.folio_cents)}</p>}
            {record.surcharge_cents > 0 && <p>Comisión {money(record.surcharge_cents)} · Cobrado {money(record.amount_cents + record.surcharge_cents)}</p>}
            {paymentActions(record, stayBalance, true)}
          </article>)}
        </div>}
        {!!details?.refunds.length && <div className="folio-history-group">
          <h4>Reembolsos registrados</h4>
          {details.refunds.map((refund) => <article key={refund.id} className="folio-history-item">
            <strong>{money(refund.amount_cents)} · {refund.method}</strong>
            <p>{shortDate(refund.day, true)} · {refund.author} · Cobro #{refund.payment_id}</p>
            <p>{refund.reason}</p>
            {refund.folio_cents !== refund.amount_cents && <p>Aplicado a esta hoja {money(refund.folio_cents)}</p>}
          </article>)}
        </div>}
      </section>}
    </Modal>
  );
}
