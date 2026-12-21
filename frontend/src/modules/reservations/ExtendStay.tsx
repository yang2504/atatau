import { useState, type FormEvent } from "react";
import { ErrorBox, Modal } from "../../components/UI";
import { UsdConversion } from "../../components/UsdConversion";
import { StayDates } from "./StayDates";
import { addDays, api, daysBetween, shortDate, today } from "../../lib/api";
import { lodgingTotal, normalRoomRate, paxOn } from "../../lib/lodging";
import { cents, money } from "../../lib/money";
import type { Reservation, Room } from "../../lib/types";

export function ExtendStay({ reservation, rooms, onClose, onSaved, onMove, reopening = false }: {
  reservation: Reservation;
  rooms: Room[];
  onClose: () => void;
  onSaved: () => Promise<void>;
  onMove?: () => void;
  reopening?: boolean;
}) {
  const r = reservation;
  const group = r.room_assignments.length > 0;
  const linked = r.partial_stays.length > 0 || r.private_shares.length > 0;
  const pax = linked ? paxOn(r, r.check_out) : r.pax;
  const rates = rooms.map((room) => normalRoomRate(room,
    r.room_assignments.find((place) => place.room_id === room.id)?.pax ?? pax, r.breakfast));
  const suggested = rates.length && rates.every(Boolean)
    ? rates.reduce((sum, rate) => sum + (rate?.nightly_cents ?? 0), 0) : null;
  const [start, setStart] = useState(r.check_in);
  const firstEnd = reopening ? [addDays(r.check_out, 1), addDays(today(), 1)].sort().at(-1)! : r.check_out;
  const [end, setEnd] = useState(reopening ? firstEnd : addDays(r.check_out, 1));
  const [rate, setRate] = useState(suggested !== null ? (suggested / 100).toFixed(2) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const added = daysBetween(start, r.check_in) + daysBetween(r.check_out, end);
  const valid = start <= r.check_in && end >= firstEnd && added > 0;
  const priced = /^\d{1,7}([.,]\d{1,2})?$/.test(rate);
  const extra = priced && valid ? added * cents(rate) : 0;
  const original = lodgingTotal(r, r.check_in, r.check_out, r.nightly_cents ?? 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/reservations/${r.id}/${reopening ? "reopen" : "extend"}`, {
        check_in: start, check_out: end,
        expected_check_in: r.check_in, expected_check_out: r.check_out,
        extension_nightly_cents: cents(rate),
        expected_departure_id: reopening ? r.departure_id : undefined,
      });
      await onSaved();
      onClose();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Alargar estadía" onClose={() => { if (!busy) onClose(); }}>
      <form className="form-stack" onSubmit={submit}>
        <p><strong>{r.guest_name}</strong> · {rooms.map((room) => room.name).join(", ")} · Reserva #{r.id}</p>
        <p className="muted">Estadía actual del {shortDate(r.check_in)} al {shortDate(r.check_out)}. Las noches actuales conservan su tarifa.</p>
        <ErrorBox message={error} />
        {onMove && <div className="row-actions"><button type="button" className="button secondary" onClick={onMove} disabled={busy}>
          Alargar en otra habitación
        </button></div>}
        {linked ? <StayDates start={start} end={end} fixedStart minEnd={addDays(firstEnd, reopening ? 0 : 1)}
          maxEnd={addDays(start, 366)} onChange={(_, nextEnd) => setEnd(nextEnd)} /> : <div className="form-grid">
          <label>Nueva llegada<input type="date" value={start} max={r.check_in} disabled={!!r.moves.length || linked}
            onChange={(e) => setStart(e.target.value)} required /></label>
          <label>Nueva salida<input type="date" value={end} min={firstEnd} onChange={(e) => setEnd(e.target.value)} required /></label>
        </div>}
        <label>{group ? "Tarifa total del grupo por noche adicional" : `Tarifa normal por noche adicional para ${pax} PAX`} (Bs)
          <input inputMode="decimal" pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
            value={rate} onChange={(e) => setRate(e.target.value)} required />
        </label>
        <UsdConversion onApply={setRate} />
        {suggested === null && <p className="muted">Ingresa la tarifa acordada para las noches adicionales.</p>}
        {valid && priced && <div className="form-note">
          <p>{r.nightly_cents === null ? "Importes registrados hasta ahora" : "Estadía actual"} · {money(original)}</p>
          <p>Noches adicionales · {added} · {money(extra)}</p>
          <p><strong>Nuevo total de hospedaje · {money(original + extra)}</strong></p>
          <p>Saldo de hospedaje · {money(Math.max(0, original + extra - r.lodging_paid_cents))}</p>
        </div>}
        <div className="modal-actions">
          <button className="button secondary" type="button" disabled={busy} onClick={onClose}>Cerrar</button>
          <button className="button primary" disabled={busy || !valid || !priced}>Guardar extensión</button>
        </div>
      </form>
    </Modal>
  );
}
