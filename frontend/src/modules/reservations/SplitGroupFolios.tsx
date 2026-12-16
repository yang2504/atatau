import { useState, type FormEvent } from "react";
import { ErrorBox } from "../../components/UI";
import { api, shortDate } from "../../lib/api";
import { cents, money } from "../../lib/money";
import type { Room } from "../../lib/types";

type RoomSplitPlan = {
  version: string;
  nightly_cents: number;
  rooms: { room_id: number; pax: number; nightly_cents: number }[];
  services: { id: number; day: string; service: string; detail: string; total_cents: number; paid_cents: number }[];
};

export function SplitGroupFolios({ reservationId, rooms, plan, onBack, onSaved }: {
  reservationId: number;
  rooms: Room[];
  plan: RoomSplitPlan;
  onBack: () => void;
  onSaved: () => Promise<void>;
}) {
  const [rates, setRates] = useState<Record<number, string>>(() =>
    Object.fromEntries(plan.rooms.map((room) => [room.room_id, (room.nightly_cents / 100).toFixed(2)])));
  const [destinations, setDestinations] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const roomName = (id: number) => rooms.find((room) => room.id === id)?.name ?? `Habitación #${id}`;
  const roomRates = plan.rooms.map(({ room_id }) => {
    const rate = rates[room_id];
    return { room_id, nightly_cents: /^\d{1,7}([.,]\d{1,2})?$/.test(rate) ? cents(rate) : null };
  });
  const total = roomRates.reduce((sum, room) => sum + (room.nightly_cents ?? 0), 0);
  const valid = total === plan.nightly_cents && roomRates.every((room) => room.nightly_cents !== null) &&
    plan.services.every((service) => destinations[service.id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!saved && !valid)) return;
    setBusy(true);
    setError("");
    let applied = saved;
    try {
      if (!applied) {
        await api(`/reservations/${reservationId}/room-folios/split`, {
          version: plan.version,
          rooms: roomRates,
          services: plan.services.map((service) => ({ id: service.id, room_id: destinations[service.id] })),
        });
        applied = true;
        setSaved(true);
      }
      await onSaved();
    } catch (error) {
      setError(applied ? "Las hojas ya se separaron. Pulsa Actualizar vista para ver el cambio." : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="form-stack" onSubmit={submit}>
    <ErrorBox message={error} />
    {!saved && <>
      <p>La reserva conserva su número, titular y fechas. Reparte la tarifa original entre los cuartos para cobrar cada saldo por separado.</p>
      <fieldset className="form-grid" disabled={busy}>
        <legend>Tarifa por noche de cada cuarto</legend>
        {plan.rooms.map(({ room_id, pax }) => <label key={room_id}>
          {roomName(room_id)} · {pax} PAX (Bs)
          <input inputMode="decimal" pattern="[0-9]{1,7}([.,][0-9]{1,2})?" required value={rates[room_id]}
            onChange={(event) => setRates({ ...rates, [room_id]: event.target.value })} />
        </label>)}
      </fieldset>
      <p aria-live="polite">Total distribuido <strong>{money(total)}</strong> · Tarifa original {money(plan.nightly_cents)}</p>
      {plan.services.length > 0 && <fieldset className="form-stack" disabled={busy}>
        <legend>Consumos registrados</legend>
        <p>Elige a qué cuarto corresponde cada consumo. Sus abonos y devoluciones quedan asociados al mismo consumo.</p>
        {plan.services.map((service) => <label key={service.id}>
          {service.service} · {shortDate(service.day)} · {money(service.total_cents)}
          {service.detail && <small>{service.detail}</small>}
          {service.paid_cents > 0 && <small>Abonado {money(service.paid_cents)}</small>}
          <select required value={destinations[service.id] ?? ""}
            onChange={(event) => setDestinations({ ...destinations, [service.id]: Number(event.target.value) })}>
            <option value="">Elegir habitación</option>
            {plan.rooms.map(({ room_id }) => <option key={room_id} value={room_id}>{roomName(room_id)}</option>)}
          </select>
        </label>)}
      </fieldset>}
      <p className="form-note">Al guardar, cada cuarto tendrá su propia hoja. La separación es definitiva.</p>
    </>}
    <div className="modal-actions">
      {!saved && <button type="button" className="button secondary" disabled={busy} onClick={onBack}>Volver a la reserva</button>}
      <button className="button primary" disabled={busy || (!saved && !valid)}>
        {saved ? "Actualizar vista" : "Confirmar separación"}
      </button>
    </div>
  </form>;
}

export function loadRoomSplitPlan(reservationId: number) {
  return api<RoomSplitPlan>(`/reservations/${reservationId}/room-folios/split`);
}
