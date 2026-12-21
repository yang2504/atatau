import { useEffect, useState, type FormEvent } from "react";
import { ErrorBox, Modal } from "../../components/UI";
import { addDays, api, daysBetween, today } from "../../lib/api";
import { occupiedUnits } from "../../lib/lodging";
import { cents, money } from "../../lib/money";
import type { Data, Reservation } from "../../lib/types";
import { usePrivateDestinations } from "./privateDestinations";

type Plan = {
  day: string;
  version: string;
  room: { room_id: number; type: "private" | "dorm" };
  people: { id: number; name: string; unit_id: number }[];
  nightly_cents: number;
  check_out: string;
  nights: { day: string; adjustment_cents: number; paid_cents: number; transferable_cents: number }[];
};

export function PartialStay({ reservation: r, data, onClose, onSaved }: {
  reservation: Reservation;
  data: Data;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const path = `/reservations/${r.id}/partial-stay`;
  const firstDay = [today(), ...r.partial_stays.filter((split) => split.source_id === r.id).map((split) => split.day)]
    .sort().at(-1)!;
  const [day, setDay] = useState(firstDay);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [mode, setMode] = useState<"keep" | "move">("keep");
  const [roomId, setRoomId] = useState(0);
  const [beds, setBeds] = useState<number[]>([]);
  const [holder, setHolder] = useState("");
  const [sourceRate, setSourceRate] = useState<string | null>(null);
  const [targetRate, setTargetRate] = useState<string | null>(null);
  const [credit, setCredit] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!day) return;
    let current = true;
    api<Plan>(`${path}?day=${encodeURIComponent(day)}`).then(
      (plan) => { if (current) setPlan(plan); },
      (error: Error) => { if (current) setError(error.message); },
    );
    return () => { current = false; };
  }, [day, path]);

  const count = selected.length;
  const privateDestinations = usePrivateDestinations(r.id, day, r.check_out, mode === "move");
  const eligible = plan?.people.length ?? 0;
  const originalRate = plan?.nightly_cents ?? 0;
  const suggested = eligible ? Math.floor(originalRate * count / eligible) : 0;
  const sourceInput = sourceRate ?? ((originalRate - suggested) / 100).toFixed(2);
  const targetInput = targetRate ?? (mode === "keep" ? (suggested / 100).toFixed(2) : "");
  const moneyInput = (value: string) => /^\d{1,9}([.,]\d{1,2})?$/.test(value) ? cents(value) : null;
  const source = moneyInput(sourceInput), target = moneyInput(targetInput), transferred = moneyInput(credit);
  const blocked = new Set(data.reservations.filter((entry) => entry.id !== r.id)
    .flatMap((entry) => occupiedUnits(entry, day, r.check_out)));
  const places = count === 0 ? [] : data.rooms.filter((room) => room.active && room.id !== plan?.room.room_id)
    .map((room) => {
      const share = privateDestinations.find((place) => place.room_id === room.id && place.free_pax >= count);
      return { room, share, available: room.units.filter((unit) => unit.active && (!blocked.has(unit.id) || unit.id === share?.unit_id)) };
    })
    .filter(({ room, available }) => room.type === "private" ? room.capacity >= count && available.length : available.length >= count);
  const destination = places.find(({ room }) => room.id === roomId);
  const units = destination?.room.type === "private" ? [destination.available[0].id]
    : beds.filter((id) => destination?.available.some((unit) => unit.id === id));
  const nights = daysBetween(day, r.check_out);
  const available = plan?.nights.reduce((sum, night) => sum + night.transferable_cents, 0) ?? 0;
  const minimum = plan?.nights.reduce((sum, night) => sum + Math.max(0, night.paid_cents - ((source ?? 0) + night.adjustment_cents)), 0) ?? 0;
  const cannotApply = plan?.nights.some((night) => night.paid_cents - ((source ?? 0) + night.adjustment_cents) > night.transferable_cents
    || (source ?? 0) + night.adjustment_cents < 0);
  const maximum = Math.min(available, Math.max(0, nights) * (target ?? 0));
  const paid = plan?.nights.reduce((sum, night) => sum + night.paid_cents, 0) ?? 0;
  const adjustment = plan?.nights.reduce((sum, night) => sum + night.adjustment_cents, 0) ?? 0;
  const defaultHolder = plan?.people.find((guest) => selected.includes(guest.id))?.name ?? "";
  const valid = !!plan && count > 0 && count < eligible && source !== null && source <= 100_000_000 &&
    target !== null && target <= 100_000_000 && transferred !== null && transferred >= minimum && transferred <= maximum &&
    !cannotApply && (mode === "keep" || !!destination && units.length === (destination.room.type === "private" ? 1 : count));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!saved && (!valid || !plan))) return;
    setBusy(true);
    setError("");
    let applied = saved;
    try {
      if (!applied && plan) {
        await api(path, { version: plan.version, day, mode, guest_ids: selected, unit_ids: units,
          source_nightly_cents: source, target_nightly_cents: target, credit_cents: transferred,
          share_with_reservation_id: destination?.share?.owner_id,
          holder: holder.trim() || defaultHolder });
        applied = true;
        setSaved(true);
      }
      await onSaved();
      onClose();
    } catch (error) {
      setError(applied ? "Las hojas ya se separaron. Pulsa Actualizar vista." : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={`Separar huéspedes y cuenta · Reserva #${r.id}`} onClose={() => { if (!busy) onClose(); }}>
    <form className="form-stack" onSubmit={submit}>
      <ErrorBox message={error} />
      {!saved && <fieldset className="form-stack" disabled={busy}>
        <label>Desde qué noche
          <input type="date" min={firstDay} max={addDays(r.check_out, -1)} required value={day}
            onChange={(event) => {
              setDay(event.target.value); setPlan(null); setError(""); setSelected([]); setBeds([]);
              setSourceRate(null); setTargetRate(null); setCredit("");
            }} />
        </label>
        {plan && <>
          <fieldset>
            <legend>Huéspedes para la nueva hoja</legend>
            <div className="bed-options">{plan.people.map((guest) => {
              const bed = data.rooms.find((room) => room.id === plan.room.room_id)?.units.find((unit) => unit.id === guest.unit_id);
              const checked = selected.includes(guest.id);
              return <label key={guest.id} className="bed-option"><input type="checkbox" checked={checked}
                disabled={!checked && count >= eligible - 1}
                onChange={() => { setSelected(checked ? selected.filter((id) => id !== guest.id) : [...selected, guest.id]); setBeds([]); }} />
                {guest.name}{plan.room.type === "dorm" && bed ? ` · ${bed.label}` : ""}
              </label>;
            })}</div>
          </fieldset>
          <label>Qué deseas hacer<select value={mode} onChange={(event) => {
            setMode(event.target.value === "move" ? "move" : "keep"); setTargetRate(null); setBeds([]);
          }}>
            <option value="keep">Separar pagos sin cambiar de habitación</option>
            <option value="move">Trasladar a otra habitación y separar pagos</option>
          </select></label>
          {mode === "move" && <>
            <label>Habitación de destino<select value={destination ? roomId : ""} required
              onChange={(event) => { setRoomId(Number(event.target.value)); setBeds([]); }}>
              <option value="">{places.length ? "Elegir habitación" : "Sin habitaciones disponibles para esta selección"}</option>
              {places.map(({ room, share }) => <option key={room.id} value={room.id}>{room.name}
                {share && ` · Compartir con ${share.guest_name} · ${share.free_pax} plazas libres`}</option>)}
            </select></label>
            {destination?.room.type === "dorm" && <fieldset><legend>Camas de destino</legend>
              <div className="bed-options">{destination.available.map((unit) => <label className="bed-option" key={unit.id}>
                <input type="checkbox" checked={beds.includes(unit.id)}
                  onChange={() => setBeds(beds.includes(unit.id) ? beds.filter((id) => id !== unit.id) : [...beds, unit.id])} />{unit.label}
              </label>)}</div>
            </fieldset>}
          </>}
          <label>A nombre de quién queda la nueva hoja
            <input value={holder} placeholder={defaultHolder || "Selecciona los huéspedes"} maxLength={100}
              onChange={(event) => setHolder(event.target.value)} />
          </label>
          <div className="form-grid">
            <label>Tarifa por noche del grupo que se queda (Bs)
              <input required inputMode="decimal" value={sourceInput} onChange={(event) => setSourceRate(event.target.value)} />
            </label>
            <label>Tarifa por noche del grupo separado (Bs)
              <input required inputMode="decimal" value={targetInput} onChange={(event) => setTargetRate(event.target.value)} />
            </label>
          </div>
          <label>Abono que pasa a la nueva hoja (Bs)
            <input required inputMode="decimal" placeholder="Escribe 0 si no hay traspaso" value={credit} onChange={(event) => setCredit(event.target.value)} />
          </label>
          <div aria-live="polite" className="form-note">
            {cannotApply || minimum > maximum
              ? "Ajusta las tarifas para que los abonos existentes puedan aplicarse en ambas hojas."
              : <>Puedes traspasar de <strong>{money(minimum)}</strong> a <strong>{money(maximum)}</strong> de los abonos de estas noches.</>}
            {valid && <p>Saldo de estas noches en la hoja original · {money(nights * (source ?? 0) + adjustment - paid + (transferred ?? 0))}
              <br />Saldo inicial de la nueva hoja · {money(nights * (target ?? 0) - (transferred ?? 0))}</p>}
          </div>
          <p>Las noches anteriores y los consumos registrados quedan en la hoja original. El traspaso del abono conserva el cobro original en caja.</p>
        </>}
      </fieldset>}
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Volver</button>
        <button className="button primary" disabled={busy || (!saved && !valid)}>{saved ? "Actualizar vista" : "Confirmar separación"}</button>
      </div>
    </form>
  </Modal>;
}
