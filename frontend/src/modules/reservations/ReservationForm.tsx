import "./ReservationForm.css";
import { lazy, Suspense, useRef, useState, type FormEvent } from "react";
import { UsdConversion } from "../../components/UsdConversion";
import type { Data, Draft, Reservation, RoomAssignment } from "../../lib/types";
import { api, today, addDays, daysBetween, shortDate, statusNames, localDateTime } from "../../lib/api";
import { Modal, ErrorBox, Icon } from "../../components/UI";
import { BreakfastPlan, type BreakfastChoice } from "./BreakfastPlan";
import { StayDates } from "./StayDates";
import { ReservationStaff } from "./ReservationStaff";
import { cents, money, rounded, amountText, foreignPaymentMethods, paymentMethods, lodgingPaymentMethods } from "../../lib/money";
import { PaymentOptions, paymentFields } from "../../components/PaymentOptions";
import { lodgingTotal, normalRoomRate, occupiedUnits, paxOn } from "../../lib/lodging";
import { guestUnits, privateMembers, roomNight } from "../../lib/privateRooms";
import { GroupRooms } from "./GroupRooms";
import { AddGuest } from "./AddGuest";
import { DocumentScanner } from "./DocumentScanner";
import { SplitGroupFolios, loadRoomSplitPlan } from "./SplitGroupFolios";
import { ExtendStay } from "./ExtendStay";
const PartialStay = lazy(() => import("./PartialStay").then((module) => ({ default: module.PartialStay })));

function canSplitStay(r: Reservation) {
  const day = today();
  const first = [day, ...r.partial_stays.filter((split) => split.source_id === r.id).map((split) => split.day)].sort().at(-1)!;
  return r.status === "in_house" && paxOn(r, first) > 1 && r.check_out > first && r.check_in <= day &&
    r.folio_mode === "shared" && !r.room_assignments.length && !r.added_guests.length;
}

export function ReservationForm({
  data,
  reservation,
  draft,
  onClose,
  onSaved,
  onOpenFolio,
  onMove,
  canReverseNoShow,
}: {
  data: Data;
  reservation?: Reservation;
  draft?: Draft;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onOpenFolio?: (reservation: Reservation, roomId?: number) => void;
  onMove?: (reservation: Reservation) => void;
  canReverseNoShow: boolean;
}) {
  const r = reservation;
  const [separatingStay, setSeparatingStay] = useState(false);
  const [extendingLinked, setExtendingLinked] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [confirmingNoShow, setConfirmingNoShow] = useState(false);
  const [splitPlan, setSplitPlan] = useState<Awaited<ReturnType<typeof loadRoomSplitPlan>> | null>(null);
  const [splitError, setSplitError] = useState("");
  const [reopenError, setReopenError] = useState("");
  const [bedDay] = useState(today);
  const currentSpans = r?.occupancy.filter((span) => span.starts_on <= bedDay && span.ends_on > bedDay) ?? [];
  const editingBeds = r?.status === "in_house" && data.rooms.some((room) => room.type === "dorm" &&
    room.units.some((unit) => currentSpans.some((span) => span.unit_id === unit.id)));
  const [bedChoices, setBedChoices] = useState<Record<string, number[]>>({});
  const bedGroups = editingBeds ? data.rooms.filter((room) => room.type === "dorm").flatMap((room) => {
    const here = currentSpans.filter((span) => room.units.some((unit) => unit.id === span.unit_id));
    const primary = here.filter((span) => span.guest_id === null);
    const groups = [...(primary.length ? [primary] : []), ...here.filter((span) => span.guest_id !== null).map((span) => [span])];
    return groups.map((spans) => {
      const guest = r.added_guests.find((guest) => guest.id === spans[0].guest_id);
      const key = guest ? `guest-${guest.id}` : `room-${room.id}`;
      const assigned = spans.map((span) => span.unit_id);
      const selected = bedChoices[key] ?? assigned;
      const until = spans[0].ends_on;
      const occupied = new Set(data.reservations.filter((other) => other.id !== r.id)
        .flatMap((other) => occupiedUnits(other, bedDay, until)));
      for (const span of r.occupancy)
        if (span.starts_on < until && span.ends_on > bedDay && !spans.some((s) => s.slot === span.slot)) occupied.add(span.unit_id);
      const removed = spans.filter((span) => !selected.includes(span.unit_id));
      const added = selected.filter((id) => !assigned.includes(id));
      return { room, guest, key, assigned, selected, occupied,
        changes: removed.map((span, i) => ({ slot: span.slot, from: span.unit_id, to: added[i] })) };
    });
  }) : [];
  const bedsReady = bedGroups.every((group) => group.selected.length === group.assigned.length);
  const bedChanges = bedGroups.flatMap((group) => group.changes);
  const [addingGuest, setAddingGuest] = useState(false);
  const [group, setGroup] = useState(!!r?.room_assignments.length);
  const [assignments, setAssignments] = useState<RoomAssignment[]>(r?.room_assignments ?? []);
  const [byRoom, setByRoom] = useState(!!r?.group_folio_by_room);
  const [roomRates, setRoomRates] = useState<Record<number, string>>({});
  const splitGroup = group && byRoom;
  const initialUnit = (editingBeds ? currentSpans.find((span) => !span.guest_id)?.unit_id : undefined) ?? r?.unit_ids[0] ?? draft?.unit_id;
  const initialRoom =
    data.rooms.find((room) => room.units.some((u) => u.id === initialUnit)) ??
    data.rooms.find((room) => room.active);
  const [roomId, setRoomId] = useState(initialRoom?.id ?? 0);
  const [units, setUnits] = useState<number[]>(
    r?.unit_ids ??
      (initialUnit
        ? [initialUnit]
        : initialRoom?.type === "private"
          ? [initialRoom.units[0].id]
          : []),
  );
  const [start, setStart] = useState(r?.check_in ?? draft?.check_in ?? today());
  const [end, setEnd] = useState(
    r?.check_out ?? draft?.check_out ?? addDays(today(), 1),
  );
  const [pax, setPax] = useState(r?.pax ?? 1);
  const [mode, setMode] = useState(r?.folio_mode ?? "shared");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const room = data.rooms.find((room) => room.id === roomId);
  const [platformId, setPlatformId] = useState(r?.platform_id ?? 1);
  const [status, setStatus] = useState(r?.status === "pending" ? "pending" : "confirmed");
  const lastRange = useRef({ start, end });
  const [plan, setPlan] = useState<BreakfastChoice>(r?.breakfast ? "all" : r?.breakfast_days.length ? r.breakfast_days : "none");
  const breakfast = Number(plan === "all");
  const breakfastDays = Array.isArray(plan) ? plan.filter((day) => start < day && day <= end) : [];
  const breakfastPicker = <BreakfastPlan start={start} end={end} value={plan} onChange={setPlan} />;
  const [roundPrevious, setRoundPrevious] = useState(false);
  const [agreed, setAgreed] = useState<{ key: string; value: string }>();
  const [collectOnArrival, setCollectOnArrival] = useState(false);
  const [arrivalMethod, setArrivalMethod] = useState(r ? "Efectivo" : "");
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advanceMethod, setAdvanceMethod] = useState("Efectivo");
  const [saved, setSaved] = useState(false);
  const [groupRateOverride, setGroupRateOverride] = useState<string | null>(
    group && r?.nightly_cents != null ? amountText(r.nightly_cents) : null,
  );
  const [rateOverride, setRateOverride] = useState<string | null>(
    r?.nightly_cents != null ? amountText(r.nightly_cents) : null,
  );
  // Meal dates are independent of the negotiated price, even when the room has two rate cards.
  const breakfastRate = room?.guest_rates.find((rate) => rate.pax === pax && rate.breakfast === 1);
  const suggested =
    (platformId !== 1 ? room?.rates.find((rate) => rate.platform_id === platformId) : undefined) ??
    normalRoomRate(room, pax, 0);
  const groupPax = assignments.reduce((sum, item) => sum + item.pax, 0);
  const groupRates = assignments.map((item) => {
    const room = data.rooms.find((room) => room.id === item.room_id);
    return (platformId !== 1 ? room?.rates.find((rate) => rate.platform_id === platformId) : undefined) ??
      normalRoomRate(room, item.pax, 0);
  });
  const groupSuggested = groupRates.length && groupRates.every(Boolean)
    ? groupRates.reduce((sum, rate) => sum + (rate?.nightly_cents ?? 0), 0) : null;
  const billingReservation = splitGroup && r ? data.reservations.find((reservation) => reservation.id === r.id) ?? r : r;
  const savedRoomFolios = billingReservation?.room_folios;
  const groupRoomAccounts = assignments.map((item, index) => {
    const folio = savedRoomFolios?.find((folio) => folio.room_id === item.room_id);
    const suggestedRate = groupRates[index]?.nightly_cents;
    const input = folio ? (folio.nightly_cents / 100).toFixed(2)
      : roomRates[item.room_id] ?? (suggestedRate === undefined ? "" : (suggestedRate / 100).toFixed(2));
    const amount = /^\d{1,7}([.,]\d{1,2})?$/.test(input) ? cents(input) : null;
    return { ...item, folio, input, amount, name: data.rooms.find((room) => room.id === item.room_id)?.name ?? "Habitación" };
  });
  const roomRatesReady = groupRoomAccounts.every(({ amount }) => amount !== null && amount <= 100_000_000);
  const roomRateTotal = groupRoomAccounts.reduce((sum, room) => sum + (room.amount ?? 0), 0);
  const rate = group
    ? splitGroup ? roomRatesReady ? (roomRateTotal / 100).toFixed(2) : ""
      : groupRateOverride ?? (groupSuggested !== null ? amountText(groupSuggested) : "")
    : rateOverride ?? (!r && suggested ? amountText(suggested.nightly_cents) : "");
  const nights = end ? daysBetween(start, end) : 0;
  const canArrive = r?.status === "confirmed" || r?.status === "pending";
  const directToday = !r && platformId === 1 && start === today();
  const registerNow = directToday && status === "confirmed";
  const priced = /^\d{1,7}([.,]\d{1,2})?$/.test(rate) && (!group || cents(rate) <= 100_000_000);
  const lodgingPaid = billingReservation?.lodging_paid_cents ?? 0;
  const editableTotal = priced && nights > 0 && !splitGroup && !billingReservation?.has_custom_rates &&
    !billingReservation?.added_guests.length && !lodgingPaid && !billingReservation?.lodging_adjustment_cents &&
    r?.status !== "cancelled" && r?.status !== "checked_out";
  const quote = priced ? cents(rate) * nights : 0;
  const priorTotal = lodgingTotal(billingReservation, start, end, priced ? cents(rate) : 0);
  const previousFraction = editableTotal && r && cents(rate) === r.nightly_cents && priorTotal % 100 !== 0;
  const canAgree = editableTotal && (!previousFraction || roundPrevious || collectOnArrival);
  const keepTotal = r && priced && cents(rate) === r.nightly_cents && priorTotal % 100 === 0;
  const defaultTotal = keepTotal ? priorTotal : Math.max(quote ? 100 : 0, Math.round(quote / 100) * 100);
  const totalKey = [group, roomId, platformId, start, end, rate, group ? groupPax : pax].join("/");
  const totalInput = agreed?.key === totalKey ? agreed.value : amountText(defaultTotal);
  const setTotal = (value: string) => setAgreed({ key: totalKey, value });
  const total = canAgree ? Number(totalInput) * 100 : priorTotal;
  const adjustedLodgingTotal = total + (billingReservation?.lodging_adjustment_cents ?? 0);
  const lodgingDue = Math.max(0, adjustedLodgingTotal - lodgingPaid);
  const collect = !splitGroup && collectOnArrival && lodgingDue > 0;
  const advanceBase = /^\d{1,9}([.,]\d{1,2})?$/.test(advanceAmount) ? cents(advanceAmount) : 0;
  const historical = r?.status === "cancelled" || (r?.status === "checked_out" && r.check_out <= today());
  const groupGuestLabels = [...assignments].sort((a, b) => a.room_id - b.room_id).flatMap((item) =>
    Array.from({ length: Number.isInteger(item.pax) ? Math.min(30, Math.max(0, item.pax)) : 0 },
      () => data.rooms.find((room) => room.id === item.room_id)?.name));
  const conflicting = new Set(
    data.reservations
      .filter(
        (other) =>
          other.id !== r?.id,
      )
      .flatMap((other) => occupiedUnits(other, start, end)),
  );
  const groupReady = assignments.length >= 2 && (!r || groupPax === r.pax) && assignments.every((item) => {
    const room = data.rooms.find((room) => room.id === item.room_id);
    if (r && splitGroup && r.room_assignments.find((saved) => saved.room_id === item.room_id)?.pax !== item.pax) return false;
    return editingBeds || historical || (room?.active && Number.isInteger(item.pax) && item.pax >= 1 && item.pax <= room.capacity &&
      (room.type === "private" ? item.unit_ids.length === 1 : item.unit_ids.length === item.pax) &&
      item.unit_ids.every((id) => !conflicting.has(id) && room.units.some((unit) => unit.id === id && unit.active)));
  });
  const groupAdvanceInvalid = group && !splitGroup && !r && !registerNow && !collect && advanceAmount.trim() !== "" &&
    (advanceBase === 0 || advanceBase > lodgingDue);

  function chooseGroup() {
    if (!assignments.length && draft?.unit_id && initialRoom && !conflicting.has(draft.unit_id))
      setAssignments([{ room_id: initialRoom.id, unit_ids: [draft.unit_id], pax: 1 }]);
    setGroup(true);
  }

  async function prepareRoomSplit() {
    if (!r || busy) return;
    setBusy(true);
    setSplitError("");
    try {
      setSplitPlan(await loadRoomSplitPlan(r.id));
    } catch (error) {
      setSplitError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function reopenStay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!r || busy) return;
    const fields = new FormData(event.currentTarget);
    const newCheckout = fields.get("check_out");
    setBusy(true);
    setReopenError("");
    setError("");
    let applied = false;
    try {
      await api(`/reservations/${r.id}/reopen`, {
        expected_check_in: r.check_in,
        expected_check_out: r.check_out,
        expected_departure_id: r.departure_id,
        check_in: newCheckout ? r.check_in : undefined,
        check_out: newCheckout || undefined,
        extension_nightly_cents: newCheckout ? cents(String(fields.get("rate"))) : undefined,
      });
      applied = true;
      setReopening(false);
      setSaved(true);
      await onSaved();
      onClose();
    } catch (error) {
      if (applied) setError("La salida se revirtió. Actualiza la vista para ver el cambio.");
      else setReopenError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function restoreArrival(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!r || busy) return;
    setBusy(true);
    setError("");
    let applied = saved;
    try {
      if (!applied) {
        await api(`/reservations/${r.id}/reverse-no-show`, { expected_no_show_at: r.no_show_at });
        applied = true;
        setSaved(true);
      }
      await onSaved();
      onClose();
    } catch (error) {
      setError(applied ? "La llegada ya se corrigió. Pulsa Actualizar vista para ver el cambio." : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function updateLinkedStay(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!r || busy) return;
    const fields = event ? new FormData(event.currentTarget) : null;
    setBusy(true);
    setError("");
    let applied = saved;
    try {
      if (!applied) {
        if (fields) {
          await api(`/reservations/${r.id}`, {
            expected_check_in: r.check_in, expected_check_out: r.check_out, check_in: r.check_in,
            check_out: end, guest_name: fields.get("guest_name"),
            comments: fields.get("comments"), breakfast, breakfast_days: breakfastDays,
            arrival_time: fields.get("arrival_time"), platform_id: Number(fields.get("platform_id")),
            guest_names: r.guests.filter((guest) => fields.has(`linked_guest_${guest.id}`))
              .map((guest) => ({ id: guest.id, name: fields.get(`linked_guest_${guest.id}`) })),
          }, "PUT");
        } else if (r.status === "checked_out")
          await api(`/reservations/${r.id}/reopen`, { expected_check_out: r.check_out, expected_departure_id: r.departure_id });
        else await api(`/reservations/${r.id}/operation`, { status: "checked_out" });
        applied = true;
        setSaved(true);
      }
      await onSaved();
      onClose();
    } catch (error) {
      setError(applied ? "El cambio ya se guardó. Pulsa Actualizar vista." : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (saved) {
      setBusy(true);
      try {
        await onSaved();
        onClose();
      } catch {
        setError("La reserva ya se guardó. Intenta actualizar la vista nuevamente.");
      } finally {
        setBusy(false);
      }
      return;
    }
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const operation = submitter instanceof HTMLButtonElement ? submitter.value : "";
    if (!bedsReady) {
      setError("Selecciona una cama por persona antes de guardar.");
      return;
    }
    if (operation === "cancelled" && !window.confirm(group
      ? "¿Cancelar la reserva de grupo y liberar todas sus habitaciones?"
      : "¿Cancelar esta reserva y liberar sus fechas?")) return;
    if (group && (!end || nights < 1 || !priced || groupAdvanceInvalid || (!groupReady && operation !== "cancelled"))) {
      setError("Revisa las habitaciones, las plazas, la tarifa y el importe del adelanto.");
      return;
    }
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      await api(
        `/reservations${r ? `/${r.id}` : ""}`,
        {
          guest_name: form.get("guest_name"),
          guest_names: Array.from({ length: group ? groupGuestLabels.length : pax }, (_, i) =>
            form.get(`guest_${i}`),
          ),
          pax: group ? groupPax : pax,
          check_in: start,
          check_out: end,
          platform_id: platformId,
          nightly_cents:
            r?.nightly_cents === null && (splitGroup || !rate) ? undefined : cents(rate),
          arrival_time: form.get("arrival_time"),
          status: operation === "pay_stay" ? r?.status : operation === "advance" ? "pending" : operation ||
            (status === "confirmed" && r && ["in_house", "checked_out", "cancelled"].includes(r.status) ? r.status : status),
          breakfast, breakfast_days: breakfastDays,
          lodging_total_cents: canAgree && operation !== "cancelled" && (!r || total !== priorTotal || cents(rate) !== r.nightly_cents)
            ? total : undefined,
          folio_mode: group ? "shared" : mode,
          group_folio_by_room: Number(splitGroup),
          folio_holder: !group && mode === "shared" ? form.get("folio_holder") : undefined,
          unit_ids: group ? undefined : units,
          room_assignments: group ? splitGroup && !r ? groupRoomAccounts.map(({ room_id, pax, unit_ids, amount }) =>
            ({ room_id, pax, unit_ids, room_nightly_cents: amount })) : assignments : undefined,
          bed_change: bedChanges.length ? { day: bedDay, changes: bedChanges } : undefined,
          comments: form.get("comments"),
          check_in_payment: (registerNow || operation === "in_house") && collect
            ? { ...paymentFields(form, arrivalMethod), method: arrivalMethod, amount_cents: lodgingDue }
            : undefined,
          stay_payment: collect && !(registerNow || operation === "in_house") && operation !== "advance" && operation !== "cancelled"
            ? { ...paymentFields(form, arrivalMethod), method: arrivalMethod, amount_cents: lodgingDue }
            : undefined,
          advance_payment: operation === "advance" || (group && !splitGroup && !r && !registerNow && !collect && advanceBase > 0)
            ? { ...paymentFields(form, advanceMethod, "advance"), method: advanceMethod, amount_cents: advanceBase, expected_balance_cents: lodgingDue }
            : undefined,
        },
        r ? "PUT" : "POST",
      );
      setSaved(true);
      try {
        await onSaved();
        onClose();
      } catch {
        setError("La reserva ya se guardó. Actualiza la vista para ver los cambios.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (r?.status === "no_show") return <Modal title={`Reserva #${r.id} · No show`} onClose={onClose}>
    <div className="form-stack">
      <h3>{r.guest_name}</h3>
      <p>{shortDate(r.check_in, true)} → {shortDate(r.check_out, true)} · {r.pax + r.added_guests.length} PAX</p>
      <p className="form-note">La llegada no se registró en la fecha prevista. Se liberaron todas las plazas de la reserva.</p>
      {r.no_show_at && <p className="muted">Registro automático · {localDateTime(r.no_show_at)}</p>}
      <div className="modal-actions">
        {onOpenFolio && !confirmingNoShow && <button type="button" className="button secondary" onClick={() => onOpenFolio(r)}>
          <Icon name="receipt" size={16} /> Ver hojas de consumo
        </button>}
        {canReverseNoShow && !confirmingNoShow && <button type="button" className="button primary"
          onClick={() => setConfirmingNoShow(true)}>Revertir No show</button>}
      </div>
      {confirmingNoShow && <form className="form-stack" onSubmit={restoreArrival}>
        <ErrorBox message={error} />
        {!saved && <p>Confirma que los huéspedes sí llegaron. Se conservarán las fechas, las hojas de consumo y sus abonos.
          {r.check_out < today() ? " La estadía quedará como Salida registrada." : " La reserva quedará En casa."}</p>}
        <div className="modal-actions">
          {!saved && <button type="button" className="button secondary" disabled={busy}
            onClick={() => { setError(""); setConfirmingNoShow(false); }}>Volver</button>}
          <button className="button primary" disabled={busy}>{saved ? "Actualizar vista" : "Confirmar llegada"}</button>
        </div>
      </form>}
    </div>
  </Modal>;
  if (separatingStay && r)
    return <Suspense fallback={<Modal title="Separar huéspedes y cuenta" onClose={() => setSeparatingStay(false)}>
      <p role="status">Cargando la reserva…</p>
    </Modal>}>
      <PartialStay reservation={r} data={data} onClose={() => setSeparatingStay(false)}
        onSaved={async () => { await onSaved(); onClose(); }} />
    </Suspense>;
  if (r && (r.partial_stays.length || r.private_shares.length)) {
    const outgoing = r.partial_stays.filter((split) => split.source_id === r.id);
    const separate = new Set(outgoing.filter((split) => split.day <= today()).flatMap((split) => split.guest_ids));
    const roomUnits = guestUnits(r, addDays(r.check_out, -1));
    const rooms = data.rooms.filter((room) => room.units.some((unit) => roomUnits.has(unit.id)));
    const current = r.private_stays.filter((s) => s.starts_on <= today() && today() < s.ends_on)
      .map((s) => roomNight(privateMembers(data.reservations, s.room_id), today()));
    if (extendingLinked) return <ExtendStay reservation={r} rooms={rooms} reopening={r.status === "checked_out"}
      onClose={() => setExtendingLinked(false)} onSaved={async () => { await onSaved(); onClose(); }} />;
    return <Modal title={`Reserva #${r.id} · ${statusNames[r.status]}`} className="reservation-dialog" onClose={onClose}>
      <form className="form-stack" onSubmit={updateLinkedStay}>
        <ErrorBox message={error} />
        {!saved && <div className="booking-layout">
          <div className="booking-stay form-stack">
            <StayDates start={r.check_in} end={end} fixedStart minEnd={today()} maxEnd={r.check_out}
              readOnly={r.status !== "in_house"} onChange={(_, nextEnd) => setEnd(nextEnd)} />
            {breakfastPicker}
          </div>
          <div className="booking-details form-stack">
          <label>Titular de la reserva<input name="guest_name" defaultValue={r.guest_name} maxLength={100} required /></label>
          <p>{rooms.map((room) => room.name).join(" · ")} · {paxOn(r, today())} PAX en esta reserva</p>
          {current.filter((night) => night.present.length > 1).map((night) =>
            <p className="form-note" key={night.present[0].stay.room_id}>
              {data.rooms.find((room) => room.id === night.present[0].stay.room_id)?.name} · {night.pax} PAX en total hoy · {night.names}
            </p>)}
          <p className="form-note">Puedes acortar la salida si las noches que se quitan no tienen abonos ni cambios registrados. Usa Alargar estadía para añadir noches.</p>
          <div className="row-actions">
            {r.status === "in_house" && <button type="button" className="button secondary" disabled={busy}
              onClick={() => setExtendingLinked(true)}>Alargar estadía</button>}
            {canSplitStay(r) && <button type="button" className="button secondary" disabled={busy}
              onClick={() => setSeparatingStay(true)}>Separar huéspedes y cuenta</button>}
            {onMove && <button type="button" className="button secondary" disabled={busy}
              onClick={() => onMove(r)}>Cambiar de habitación</button>}
          </div>
          <details>
            <summary>Reservas vinculadas y huéspedes actuales</summary>
            <ul>{r.partial_stays.map((split) => <li key={split.child_id}>
              Reserva #{split.source_id === r.id ? split.child_id : split.source_id} · Desde el {shortDate(split.day, true)}
            </li>)}{r.private_shares.map((share) => <li key={share.reservation_id}>
              Habitación compartida con reserva #{share.owner_id === r.id ? share.reservation_id : share.owner_id} · Desde el {shortDate(share.day, true)}
            </li>)}</ul>
            <div className="form-grid">
              {r.guests.filter((guest) => !separate.has(guest.id)).map((guest, i) =>
                <label key={guest.id}>Huésped {i + 1}<input name={`linked_guest_${guest.id}`} defaultValue={guest.name} maxLength={100} required /></label>)}
            </div>
          </details>
          <div className="form-grid">
            <label>Canal<select name="platform_id" defaultValue={r.platform_id}>
              {data.platforms.filter((platform) => platform.active || platform.id === r.platform_id)
                .map((platform) => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
            </select></label>
            <label>Hora prevista de llegada<input name="arrival_time" type="time" defaultValue={r.arrival_time} /></label>
          </div>
          <label>Observaciones<textarea name="comments" defaultValue={r.comments} maxLength={2000} /></label>
          </div>
        </div>}
        <div className="modal-actions booking-actions">
          {onOpenFolio && !saved && <button type="button" className="button secondary" onClick={() => onOpenFolio(r)}>Abrir hoja de consumo</button>}
          {!saved && (r.status === "in_house" || r.status === "checked_out") &&
            <button type="button" className="button secondary" disabled={busy}
              onClick={() => r.status === "checked_out" && r.check_out < today() ? setExtendingLinked(true) : void updateLinkedStay()}>
              {r.status === "in_house" ? "Registrar salida" : "Revertir salida"}
            </button>}
          <button className="button primary" disabled={busy}>{saved ? "Actualizar vista" : "Guardar cambios"}</button>
        </div>
      </form>
    </Modal>;
  }

  return (
    <Modal title={splitPlan && r ? `Separar hojas · Reserva #${r.id}` : addingGuest ? "Ampliar huéspedes" : r ? `Reserva${group ? " de grupo" : ""} #${r.id}` : "Nueva reserva"}
      className={splitPlan || addingGuest ? "group-reservation-dialog" : "reservation-dialog"} onClose={onClose}>
      {splitPlan && r && <SplitGroupFolios reservationId={r.id} rooms={data.rooms} plan={splitPlan}
        onBack={() => setSplitPlan(null)} onSaved={async () => { await onSaved(); onClose(); }} />}
      <div hidden={!!splitPlan}>
      {addingGuest && r ? <AddGuest reservation={r} data={data} onSaved={async () => {
        await onSaved();
        onClose();
      }} onClose={() => setAddingGuest(false)} /> : <form onSubmit={submit} className="form-stack">
        <ErrorBox message={error} />
        {saved ? <div className="modal-actions">
          <button className="button primary" disabled={busy}>Actualizar vista</button>
        </div> : <>
        <fieldset className="reservation-fields form-stack" >
        {!r && <div className="tabs reservation-kind" role="group" aria-label="Tipo de reserva">
          <button type="button" aria-pressed={!group} className={!group ? "active" : ""} onClick={() => setGroup(false)}>Un cuarto</button>
          <button type="button" aria-pressed={group} className={group ? "active" : ""} onClick={chooseGroup}>Reserva de grupo</button>
        </div>}
        <div className="booking-layout">
        <div className="booking-stay form-stack">
        {group && <p className="group-common-dates">Estas fechas se aplican a todos los cuartos del grupo.</p>}
        <StayDates start={start} end={end} onChange={(from, to) => {
          setStart(from);
          setEnd(to);
          if (to) {
            const previous = lastRange.current;
            if (Array.isArray(plan)) {
              const sameLength = daysBetween(from, to) === daysBetween(previous.start, previous.end);
              const shift = sameLength ? daysBetween(previous.start, from) : 0;
              setPlan(plan.map((day) => addDays(day, shift)).filter((day) => from < day && day <= to));
            }
            lastRange.current = { start: from, end: to };
          }
        }} />
        {breakfastPicker}
        {canArrive || r?.status === "in_house" ? <p className="form-note">
          Para agregar noches con otra tarifa, usa Alargar estadía en el calendario.
        </p> : null}
        </div>
        <div className="booking-details form-stack">
        <label>
          {group ? splitGroup ? "Titular de la reserva grupal" : "Encargado de la reserva y de la cuenta" : "Huésped / responsable"}
          <input
            autoFocus
            name="guest_name"
            placeholder="Nombre y apellido"
            defaultValue={r?.guest_name}
            required
            maxLength={100}
          />
        </label>
        {group ? <>
          {editingBeds ? assignments.filter((item) => data.rooms.some((room) => room.id === item.room_id && room.type === "private"))
            .map((item) => <p key={item.room_id}>{data.rooms.find((room) => room.id === item.room_id)?.name} · {item.pax} personas</p>) :
            <GroupRooms rooms={data.rooms} assignments={assignments} occupied={conflicting}
              datesReady={nights > 0} historical={historical} fixedRooms={!!r && splitGroup} onChange={setAssignments} />}
          {r && groupPax !== r.pax && <p className="error">Distribuye las {r.pax} personas de la reserva entre los cuartos.</p>}
          {groupGuestLabels.length > 0 && <details>
            <summary>Agregar nombres de huéspedes (opcional)</summary>
            <div className="form-grid">
              {groupGuestLabels.map((name, index) => <label key={index}>
                Huésped {index + 1} · {name}
                <input name={`guest_${index}`} maxLength={100}
                  defaultValue={r?.guests[index]?.name === `Huésped ${index + 1}` ? "" : r?.guests[index]?.name} />
              </label>)}
            </div>
          </details>}
        </> : <>
        <div className="form-grid">
          <label>
            Habitación
            <select
              value={roomId}
              onChange={(e) => {
                const id = Number(e.target.value);
                setRoomId(id);
                const next = data.rooms.find((r) => r.id === id)!;
                setUnits(next.type === "private" ? [next.units[0].id] : []);
              }}
              disabled={editingBeds || !!r?.moves.length || !!onMove && r?.status === "in_house"}
              required
            >
              <option value={0} disabled>
                Seleccionar habitación
              </option>
              {data.rooms
                .filter((r) => r.active)
                .map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name} ·{" "}
                    {room.type === "private" ? "Privada" : "Dormitorio"} (
                    {room.capacity})
                  </option>
                ))}
            </select>
          </label>
          <label>
            PAX · personas
            <input
              type="number"
              min={1}
              max={room?.capacity ?? 30}
              value={pax}
              disabled={!!r}
              onChange={(e) => setPax(Number(e.target.value))}
              required
            />
          </label>
        </div>
        {!editingBeds && room?.type === "dorm" && (
          <fieldset>
            <legend>
              Una cama por persona · {units.length} seleccionada(s)
            </legend>
            <div className="bed-options">
              {room.units.filter((unit) => unit.active || units.includes(unit.id)).map((unit) => (
                <label
                  key={unit.id}
                  className={`bed-option ${conflicting.has(unit.id) ? "unavailable" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={units.includes(unit.id)}
                    disabled={historical || !!r?.moves.length || r?.status === "in_house" || (conflicting.has(unit.id) && !units.includes(unit.id))}
                    onChange={(e) =>
                      setUnits(
                        e.target.checked
                          ? [...units, unit.id]
                          : units.filter((id) => id !== unit.id),
                      )
                    }
                  />
                  {unit.label}
                  {!unit.active && " · retirada"}
                  {conflicting.has(unit.id) && " · ocupada"}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {room?.type === "private" &&
          units.some((id) => conflicting.has(id)) && (
            <p className="error">
              Esta habitación ya tiene una reserva en esas fechas.
            </p>
          )}
        {!r && pax > 1 && (
          <details>
            <summary>Agregar nombres de acompañantes (opcional)</summary>
            <div className="form-stack">
              {Array.from({ length: Math.max(0, pax - 1) }, (_, i) => (
                <label key={i}>
                  Acompañante {i + 2}
                  <input name={`guest_${i + 1}`} maxLength={100} />
                </label>
              ))}
            </div>
          </details>
        )}
        </>}
        {editingBeds && <>
          <p className="form-note">El cambio de cama se aplica desde la noche del {shortDate(bedDay)}. Desmarca la cama anterior y marca la nueva.</p>
          {bedGroups.map(({ key, room, guest, assigned, selected, occupied }) => <fieldset key={key}>
            <legend>{room.name}{guest && ` · ${guest.name}`} · {selected.length} de {assigned.length} {assigned.length === 1 ? "cama" : "camas"}</legend>
            <div className="bed-options">
              {room.units.filter((u) => u.active || selected.includes(u.id)).map((unit) => {
                const checked = selected.includes(unit.id);
                const blocked = occupied.has(unit.id) || !unit.active || !room.active;
                return <label key={unit.id} className={`bed-option${blocked ? " unavailable" : ""}`}>
                  <input type="checkbox" checked={checked} disabled={blocked && !checked}
                    onChange={() => setBedChoices({ ...bedChoices, [key]: checked ? selected.filter((id) => id !== unit.id) : [...selected, unit.id] })} />
                  {unit.label}{occupied.has(unit.id) ? " · ocupada" : (!unit.active || !room.active) && " · retirada"}
                </label>;
              })}
            </div>
          </fieldset>)}
        </>}
        <div className="form-grid">
          <label>
            Canal de reserva
            <select
              name="platform_id"
              value={platformId}
              onChange={(e) => setPlatformId(Number(e.target.value))}
            >
              {data.platforms
                .filter((p) => p.active || p.id === r?.platform_id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {!p.active ? " (inhabilitada)" : ""}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {directToday ? "¿El huésped ya llegó?" : "Estado"}
            <select name="status" value={status} onChange={(e) => setStatus(e.target.value)} disabled={r?.status === "cancelled"}>
              {["confirmed", "pending"].map((key) => (
                <option key={key} value={key}>
                  {directToday ? key === "confirmed" ? "Sí, registrar entrada" : "Aún no, guardar pendiente" : statusNames[key]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {r && <div className="booking-tools">
          {onMove && <div className="row-actions"><button type="button" className="button secondary compact" disabled={busy}
            onClick={() => onMove(r)}>{r.check_out === today() ? "Alargar en otra habitación" : "Cambiar de habitación"}</button></div>}
          {!!r.moves.length && <div className="group-booking-summary">
            <h3>Traslados registrados</h3>
            {[...new Set(r.moves.map((move) => move.day))].map((day) => <p key={day}>{shortDate(day)} · {data.rooms
              .find((room) => room.units.some((unit) => unit.id === r.moves.find((move) => move.day === day)?.unit_id))?.name}</p>)}
          </div>}
          {!r.moves.length && (canArrive || r.status === "in_house") && r.check_out > today() &&
            <div className="row-actions">
              <button type="button" className="button secondary compact" disabled={busy}
                onClick={() => setAddingGuest(true)}><Icon name="users" size={16} /> Ampliar huéspedes</button>
            </div>}
          {!!r.added_guests.length && <div className="group-booking-summary">
            <h3>Huéspedes incorporados</h3>
            <ul>{r.added_guests.map((guest) => {
              const room = data.rooms.find((item) => item.units.some((unit) => unit.id === guest.unit_id));
              const bedId = currentSpans.find((span) => span.guest_id === guest.id)?.unit_id ?? guest.unit_id;
              const bed = room?.type === "dorm" ? room.units.find((unit) => unit.id === bedId)?.label : null;
              return <li key={guest.id}>{guest.name} · desde {shortDate(guest.joined_on)} · {room?.name}{bed && ` · ${bed}`}</li>;
            })}</ul>
          </div>}
          {onOpenFolio && !splitGroup && <div className="row-actions">
            <button type="button" className="button secondary compact" disabled={busy}
              onClick={() => onOpenFolio(r)}><Icon name="receipt" size={15} /> {group ? "Abrir hoja del grupo" : "Ver hojas de consumo"}</button>
          </div>}
          {canSplitStay(r) && <div className="row-actions">
            <button type="button" className="button secondary compact" disabled={busy}
              onClick={() => setSeparatingStay(true)}><Icon name="users" size={16} /> Separar huéspedes y cuenta</button>
          </div>}
        </div>}
        {group && <label>Hojas de consumo del grupo
          <select value={byRoom ? "room" : "shared"} disabled={!!r} onChange={(event) => setByRoom(event.target.value === "room")}>
            <option value="shared">Una hoja conjunta</option>
            <option value="room">Una hoja por habitación o dormitorio</option>
          </select>
        </label>}
        {r && group && !splitGroup && r.status !== "cancelled" && <>
          <div className="row-actions">
            <button type="button" className="button secondary compact" disabled={busy} onClick={() => void prepareRoomSplit()}>
              <Icon name="receipt" size={16} /> Separar hojas por habitación
            </button>
          </div>
          <ErrorBox message={splitError} />
        </>}
        {splitGroup && groupRoomAccounts.length > 0 && <section className="group-rooms" aria-label="Hojas por habitación">
          <h3>Hojas por habitación</h3>
          <div className="form-grid">
            {groupRoomAccounts.map(({ room_id, name, pax, input, amount, folio }) => <fieldset className="group-room form-stack" key={room_id}>
              <legend>{name}</legend>
              <p>{pax} PAX</p>
              {folio && r ? <>
                <p>Tarifa base por noche · {money(folio.nightly_cents)}</p>
                <strong>{folio.balance_cents ? `Saldo pendiente · ${money(folio.balance_cents)}` : "Sin saldo pendiente"}</strong>
                {onOpenFolio && <button type="button" className="button secondary compact"
                  onClick={() => onOpenFolio(r, room_id)} aria-label={`Abrir hoja de ${name}`}>
                  <Icon name="receipt" size={16} /> Abrir hoja
                </button>}
              </> : <>
                <label>Tarifa por noche en {name} (Bs)
                  <input inputMode="decimal" pattern="[0-9]{1,7}([.,][0-9]{1,2})?" value={input} required
                    onChange={(event) => setRoomRates({ ...roomRates, [room_id]: event.target.value })} />
                </label>
                {amount !== null && nights > 0 && <p>Hospedaje · {money(amount * nights)}</p>}
              </>}
            </fieldset>)}
          </div>
          {!r && <p>Cada habitación tendrá su propio saldo. Los pagos se registran al abrir su hoja.</p>}
        </section>}
        <div className="form-grid">
          {!splitGroup && <label>
            {group ? "Tarifa total del grupo por noche" :
              `Tarifa por noche · ${pax} PAX`}{" "}
            (Bs)
            <input
              inputMode="decimal"
              pattern="[0-9]{1,7}([.,][0-9]{1,2})?"
              value={rate}
              onChange={(e) => (group ? setGroupRateOverride : setRateOverride)(e.target.value)}
              required={r?.nightly_cents !== null}
              disabled={!!r && !editableTotal && !r.has_custom_rates && Object.keys(r.night_rates).length > 0 && priced}
              placeholder="Ej. 152,53"
            />
          </label>}
          <label>
            Hora de llegada (opcional)
            <input
              name="arrival_time"
              type="time"
              defaultValue={r?.arrival_time}
            />
          </label>
        </div>
        {group && rate && !priced && <p className="error">Ingresa una tarifa válida de hasta Bs 1.000.000 por noche.</p>}
        {!splitGroup && <UsdConversion onApply={group ? setGroupRateOverride : setRateOverride} />}
        {previousFraction && !collectOnArrival && <label className="bed-option">
          <input type="checkbox" checked={roundPrevious} onChange={(event) => setRoundPrevious(event.target.checked)} />
          Redondear el total de esta reserva anterior
        </label>}
        {canAgree ? <section className="booking-total" aria-label="Hospedaje total">
          <label>Total a cobrar (Bs)
            <input type="number" inputMode="numeric" required step="1" min={quote ? 1 : 0} max={nights * 1000000}
              value={totalInput} onChange={(event) => setTotal(event.target.value)} />
          </label>
          <div>
            <span>Referencia · {nights} {nights === 1 ? "noche" : "noches"} · {money(quote)}</span>
            {quote % 100 !== 0 ? <div className="plan-options">
              {(["down", "up"] as const).map((direction) => {
                const value = rounded(quote, direction);
                return <button key={direction} type="button"
                  aria-label={`Redondear hacia ${direction === "down" ? "abajo" : "arriba"} a ${money(value)}`}
                  aria-pressed={total === value} disabled={!value}
                  onClick={() => setTotal(amountText(value))}>
                  {direction === "down" ? "↓" : "↑"} {money(value)}
                </button>;
              })}
            </div> : <p>Editable en bolivianos enteros</p>}
          </div>
        </section> : !group && (priced || total > 0) && nights > 0 &&
          <p className="form-note">Hospedaje total · {nights} {nights === 1 ? "noche" : "noches"} · {money(total)}</p>}
        {!group && !r && breakfast === 1 && breakfastRate && rate !== amountText(breakfastRate.nightly_cents) ?
          <button type="button" className="text-button" onClick={() => setRateOverride(amountText(breakfastRate.nightly_cents))}>
            Usar talonario con desayuno · {money(breakfastRate.nightly_cents)} por noche
          </button> : null}
        {!group && !r && suggested && rateOverride !== null && (
          <button
            type="button"
            className="text-button"
            onClick={() => setRateOverride(null)}
          >
            Usar tarifa sugerida · {money(suggested.nightly_cents)}
          </button>
        )}
        {group && !splitGroup && !r && groupSuggested !== null && groupRateOverride !== null &&
          <button type="button" className="text-button" onClick={() => setGroupRateOverride(null)}>
            Usar tarifas sugeridas · {money(groupSuggested)} por noche
          </button>}
        {!splitGroup && r?.status !== "cancelled" && lodgingDue > 0 && (
          <div className="form-stack booking-pay">
            <label className="bed-option">
              <input type="checkbox" checked={collectOnArrival} onChange={(e) => setCollectOnArrival(e.target.checked)} />
              Pagar estadía completa · {money(lodgingDue)}
            </label>
            {lodgingPaid > 0 && <p>Total {money(adjustedLodgingTotal)} · Abonado {money(lodgingPaid)} · Saldo {money(lodgingDue)}</p>}
            {collect && <>
              <label>Medio de pago de la estadía
                <select value={arrivalMethod} onChange={(e) => setArrivalMethod(e.target.value)} required>
                  {!r && <option value="" disabled>Seleccionar medio de pago</option>}
                  {lodgingPaymentMethods.map((method) => <option key={method}>{method}</option>)}
                </select>
              </label>
              <PaymentOptions method={arrivalMethod} base={lodgingDue} balance={lodgingDue} />
              {arrivalMethod === "A/C CAMILO" && <p className="form-note">
                Hospedaje pagado a Camilo. El huésped queda sin saldo de hospedaje y el importe pasa al estimado mensual por recibir, sin ingreso de dinero en Caja.
              </p>}
            </>}
          </div>
        )}
        <details className="booking-extra">
          <summary>{group ? "Observaciones" : "Hoja de consumo y observaciones"}{r?.comments && " · Con notas"}</summary>
          <div className="form-stack">
        {!group && <><label>
          Hoja de consumo
          <select
            value={mode}
            disabled={!!r}
            onChange={(e) => setMode(e.target.value as typeof mode)}
          >
            <option value="shared">Una cuenta a nombre del encargado</option>
            <option value="individual">Una cuenta por persona</option>
          </select>
        </label>
        {mode === "shared" && <label>
          Encargado de la cuenta
          <input name="folio_holder" maxLength={100} defaultValue={r?.folio_holder} placeholder="Si queda vacío, se usa el titular de la reserva" />
        </label>}
        {r && (
          <p className="form-note">
            El PAX original y el tipo de cuenta se conservan. Usa Ampliar huéspedes para registrar una incorporación.
          </p>
        )}
        </>}
        <label>
          Observaciones
          <textarea
            name="comments"
            defaultValue={r?.comments}
            placeholder="Hora de llegada, pedidos especiales…"
            maxLength={2000}
          />
        </label>
          </div>
        </details>
        {r && <details>
          <summary>Responsables y registro de la estadía</summary>
          <ReservationStaff reservation={r} />
        </details>}
        <DocumentScanner />
        </div>
        </div>
        </fieldset>
        {group && !splitGroup && !r && !registerNow && !collect && <fieldset className="form-stack group-advance">
          <legend>Adelanto de reserva (opcional)</legend>
          <div className="form-grid">
            <label>Importe del adelanto (Bs)
              <input inputMode="decimal" value={advanceAmount} onChange={(e) => setAdvanceAmount(e.target.value)} />
            </label>
            <label>Medio de pago del adelanto
              <select value={advanceMethod} disabled={!advanceBase} onChange={(e) => setAdvanceMethod(e.target.value)}>
                {[...paymentMethods, ...foreignPaymentMethods].map((method) => <option key={method}>{method}</option>)}
              </select>
            </label>
          </div>
          {groupAdvanceInvalid && <p className="error">Ingresa un importe válido que no supere el saldo de hospedaje.</p>}
          {advanceBase > 0 && <PaymentOptions method={advanceMethod} base={advanceBase}
              prefix="advance" balance={lodgingDue} setAmount={setAdvanceAmount} />}
        </fieldset>}
        {group && <section className="group-booking-summary" aria-label="Resumen de la reserva">
          <div>
            <h3>{splitGroup ? "Una hoja por habitación" : "Una hoja de consumo"}</h3>
            <p aria-live="polite">{assignments.length} {assignments.length === 1 ? "cuarto" : "cuartos"} · {groupPax} {groupPax === 1 ? "persona" : "personas"} · {nights || "—"} {nights === 1 ? "noche" : "noches"}</p>
          </div>
          {priced && nights > 0 && <dl>
            <div><dt>Hospedaje total</dt><dd>{money(adjustedLodgingTotal)}</dd></div>
            {!!(lodgingPaid || (!r && !splitGroup && (collect ? lodgingDue : advanceBase))) && <div>
              <dt>{r ? "Abonado" : collect ? "Saldo a cubrir" : `Adelanto indicado · ${advanceMethod}`}</dt>
              <dd>{money(r ? lodgingPaid : collect ? lodgingDue : advanceBase)}</dd>
            </div>}
            <div><dt>Saldo de hospedaje</dt><dd>{money(Math.max(0, lodgingDue - (r || splitGroup ? 0 : collect ? lodgingDue : advanceBase)))}</dd></div>
          </dl>}
        </section>}
        <div className="modal-actions booking-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cerrar
          </button>
          <button disabled={busy || !bedsReady || (group ? !groupReady || !priced || groupAdvanceInvalid : !room) || !end || r?.status === "cancelled"} className="button primary">
            {busy ? "Guardando…" : r ? "Guardar cambios" : registerNow ? (collect ? arrivalMethod === "A/C CAMILO" ? "Registrar entrada · A/C CAMILO" : "Registrar entrada y cobro" : "Registrar entrada")
              : collect ? "Crear reserva y pagar estadía" : group ? "Crear reserva de grupo" : "Crear reserva"}
          </button>
          {r?.status === "pending" && <button className="button secondary" value="confirmed" disabled={busy}>Confirmar reserva</button>}
          {r && r.status !== "cancelled" && collect && <button className="button primary" value="pay_stay" disabled={busy}>Pagar estadía completa</button>}
          {r?.status === "in_house" && <button className="button secondary" value="checked_out" disabled={busy}>
            {collect ? "Registrar salida y pagar estadía" : "Registrar salida"}
          </button>}
          {r?.status === "checked_out" && <button type="button" className="button secondary" disabled={busy}
            onClick={() => { setReopenError(""); setReopening(true); }}>Revertir salida</button>}
          {canArrive && <button className="button secondary" value="in_house" disabled={busy || (group && !groupReady)}>
            {r?.status === "pending" ? "Confirmar y registrar llegada" : "Registrar llegada"}
            {collect && (arrivalMethod === "A/C CAMILO" ? " · A/C CAMILO" : " con pago")}
          </button>}
        </div>
        {!group && r?.status === "pending" && lodgingDue > 0 && (
          <details className="form-stack">
            <summary>Registrar un adelanto sin confirmar la reserva</summary>
            <div className="form-grid">
              <label>Importe del adelanto (Bs)
                <input inputMode="decimal" value={advanceAmount} onChange={(e) => setAdvanceAmount(e.target.value)} />
              </label>
              <label>Medio de pago del adelanto
                <select value={advanceMethod} onChange={(e) => setAdvanceMethod(e.target.value)}>
                  {[...paymentMethods, ...foreignPaymentMethods].map((method) => <option key={method}>{method}</option>)}
                </select>
              </label>
            </div>
            {advanceBase > 0 && <PaymentOptions method={advanceMethod} base={advanceBase}
              prefix="advance" balance={lodgingDue} setAmount={setAdvanceAmount} />}
            <button className="button secondary" value="advance" disabled={busy || !advanceBase || advanceBase > lodgingDue}>
              Registrar adelanto
            </button>
          </details>
        )}
        {r && (
          <details>
            <summary>Acciones de la estadía</summary>
            {["in_house", "checked_out", "cancelled"].includes(r.status) && <p>{statusNames[r.status]}</p>}
            <div className="modal-actions">
              {(r.status === "cancelled"
                ? <button className="button secondary" value="confirmed" disabled={busy}>Reactivar reserva</button>
                : <button className="button secondary" value="cancelled" disabled={busy}>Cancelar reserva</button>)}
            </div>
          </details>
        )}
        </>}
      </form>}
      </div>
      {reopening && r && <Modal title="Revertir salida" onClose={() => { if (!busy) setReopening(false); }}>
        <form className="form-stack" onSubmit={reopenStay}>
          <ErrorBox message={reopenError} />
          <p>{r.guest_name} volverá a figurar como huésped en casa. Los cobros registrados se conservan.</p>
          {r.check_out < today() && <>
            <p className="form-note">La salida prevista ya pasó. Registra la nueva fecha de salida y la tarifa de las noches adicionales.</p>
            <label>Nueva salida<input type="date" name="check_out" min={addDays(today(), 1)}
              defaultValue={addDays(today(), 1)} required /></label>
            <label>Tarifa por noche adicional (Bs)<input name="rate" inputMode="decimal"
              pattern="[0-9]{1,7}([.,][0-9]{1,2})?" required /></label>
          </>}
          <div className="modal-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={() => setReopening(false)}>Cancelar</button>
            <button className="button primary" disabled={busy}>Confirmar reversión</button>
          </div>
        </form>
      </Modal>}
    </Modal>
  );
}
