import { Fragment, useState } from "react";
import type { Data, Draft, Reservation } from "../../lib/types";
import {
  addDays,
  daysBetween,
  shortDate,
  statusNames,
  today,
} from "../../lib/api";
import { Icon, Empty } from "../../components/UI";
import { reservationStaff } from "../reservations/ReservationStaff";
import { nameMatches } from "../../lib/guestSearch";
import { holdsRooms, occupiedUnits, paxOn } from "../../lib/lodging";
import { privateMembers, roomNight, type OpenRoom } from "../../lib/privateRooms";

type Night = ReturnType<typeof roomNight>;
type Block = {
  r: Reservation;
  span: Pick<Reservation["occupancy"][number], "starts_on" | "ends_on" | "original_unit_id" | "guest_id">;
  night?: Night;
};

// Una sola barra por privada. Cortarla cuando cambia el conjunto de cuentas
// evita que un traslado de mañana aparezca como parte de la noche de hoy.
function privateBlocks(nights: Night[]) {
  const blocks: Block[] = [];
  for (const night of nights) {
    if (!night.present.length) continue;
    const { reservation, stay } = night.present[0];
    const previous = blocks.at(-1);
    if (previous?.night && previous.night.present.length === night.present.length &&
      previous.night.present.every((member, i) => member.stay === night.present[i].stay)) continue;
    if (previous && previous.span.ends_on > night.day) previous.span.ends_on = night.day;
    const end = night.present.reduce((until, m) => m.stay.ends_on < until ? m.stay.ends_on : until, stay.ends_on);
    blocks.push({ r: reservation, night, span: { starts_on: night.day, ends_on: end,
      original_unit_id: stay.unit_id, guest_id: null } });
  }
  return blocks;
}

export function Calendar({
  data,
  expanded,
  onToggleExpanded,
  onNew,
  onCreate,
  onEdit,
  onExtend,
  onFolio,
  onRoom,
  onMove,
  onRooms,
}: {
  data: Data;
  expanded: boolean;
  onToggleExpanded: () => void;
  onNew: () => void;
  onCreate: (draft: Draft) => void;
  onEdit: (r: Reservation) => void;
  onExtend: (r: Reservation) => void;
  onFolio: (r: Reservation, roomId?: number) => void;
  onRoom: OpenRoom;
  onMove: (r: Reservation, unit: number, date: string) => Promise<void>;
  onRooms: () => void;
}) {
  const [start, setStart] = useState(() => addDays(today(), -2)),
    [filter, setFilter] = useState("all");
  const [roomQuery, setRoomQuery] = useState("");
  const [range, setRange] = useState(14);
  const [selection, setSelection] = useState<{
    unit: number;
    from: string;
    to: string;
  } | null>(null);
  const end = addDays(start, range);
  const currentDay = today();
  const hasFolio = new Set(data.folios.map((folio) => folio.reservation_id));
  const days = Array.from({ length: range }, (_, i) => addDays(start, i));
  const occupiedByDay = days.map(
    (day) =>
      new Set(
        data.reservations.flatMap((reservation) => occupiedUnits(reservation, day, addDays(day, 1))),
      ),
  );
  const rooms = data.rooms.filter(
    (r) => (r.active || data.reservations.some((reservation) => holdsRooms(reservation) && reservation.moves.length > 0 &&
      reservation.occupancy.some((span) => span.starts_on < end && span.ends_on > start &&
        r.units.some((unit) => unit.id === span.unit_id)))) &&
      (filter === "all" || r.type === filter) && nameMatches(roomQuery, r.name),
  );
  const hasActiveRooms = data.rooms.some((room) => room.active);
  const title = new Intl.DateTimeFormat("es-BO", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${start}T00:00:00Z`));
  function finish(unit: number, day: string) {
    if (!selection || selection.unit !== unit) return;
    const from = selection.from < day ? selection.from : day,
      to = selection.from > day ? selection.from : day;
    setSelection(null);
    onCreate({ unit_id: unit, check_in: from, check_out: addDays(to, 1) });
  }
  return (
    <section
      className="panel calendar-panel"
      onPointerLeave={() => setSelection(null)}
    >
      <div className="calendar-toolbar">
        <div className="calendar-navigation">
          <h2><Icon name="calendar" size={21} /> {title}</h2>
          <div className="button-group">
            <button
              aria-label={`${range} días anteriores`}
              onClick={() => setStart(addDays(start, -range))}
            >
              ‹
            </button>
            <button onClick={() => setStart(addDays(today(), -2))}>Hoy</button>
            <button
              aria-label={`${range} días siguientes`}
              onClick={() => setStart(end)}
            >
              ›
            </button>
          </div>
          <input
            aria-label="Ir a fecha"
            type="date"
            value={start}
            onInput={(e) => {
              if (e.currentTarget.value) setStart(e.currentTarget.value);
            }}
            onChange={(e) => {
              if (e.target.value) setStart(e.target.value);
            }}
          />
        </div>
        <div className="calendar-filters">
        <input type="search" aria-label="Buscar habitación en el calendario"
          placeholder="Buscar habitación…" value={roomQuery} onChange={(e) => setRoomQuery(e.target.value)} />
        <select aria-label="Días visibles" value={range} onChange={(e) => setRange(Number(e.target.value))}>
          <option value={7}>7 días</option>
          <option value={14}>14 días</option>
          <option value={21}>21 días</option>
        </select>
        <select
          aria-label="Filtrar habitaciones"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">Todas las habitaciones</option>
          <option value="private">Solo privadas</option>
          <option value="dorm">Solo dormitorios</option>
        </select>
        <button className="button primary compact" onClick={onNew} disabled={!hasActiveRooms}>
          <Icon name="plus" size={16} /> Nueva reserva
        </button>
        </div>
      </div>
      <div className="calendar-guide">
        {rooms.length > 0 && <p className="availability-guide">
          Privadas · PAX por noche. Dormitorios · camas libres / total por día.
        </p>}
        <button type="button" className="button secondary compact calendar-expand"
          aria-label={expanded ? "Mostrar resumen" : "Ampliar calendario"}
          aria-controls="calendar-summary" aria-expanded={!expanded}
          title={expanded ? "Mostrar resumen" : "Ampliar calendario"}
          onClick={onToggleExpanded}>
          <Icon name={expanded ? "shrink" : "expand"} size={17} />
          <span>{expanded ? "Ver resumen" : "Ampliar"}</span>
        </button>
      </div>
      {!rooms.length ? (
        <Empty
          title={
            hasActiveRooms
              ? "Sin habitaciones en este filtro"
              : "Tu recepción comienza aquí"
          }
        >
          {hasActiveRooms ? <>
            <p>Prueba con otro nombre o número de habitación.</p>
            <button className="button secondary" onClick={() => { setRoomQuery(""); setFilter("all"); }}>
              Quitar filtros
            </button>
          </> : <>
            <p>Agrega las habitaciones privadas y las camas de tus dormitorios.</p>
            <button className="button primary" onClick={onRooms}>
              Configurar habitaciones <Icon name="arrow" size={16} />
            </button>
          </>}
        </Empty>
      ) : (
        <>
          <div className="calendar-scroll" role="region" aria-label="Cuadrícula del calendario" tabIndex={0}>
            <div className={`calendar-grid days-${range}`}>
              <div className="calendar-dates">
                <div className="resource-label">HABITACIÓN / CAMA</div>
                {days.map((day) => (
                  <div
                    key={day}
                    className={`date-heading ${day === currentDay ? "is-today" : ""}`}
                    aria-current={day === currentDay ? "date" : undefined}
                  >
                    <span>
                      {new Intl.DateTimeFormat("es", {
                        weekday: "short",
                        timeZone: "UTC",
                      })
                        .format(new Date(`${day}T00:00:00Z`))
                        .replace(".", "")}
                    </span>
                    <strong>{Number(day.slice(-2))}</strong>
                  </div>
                ))}
              </div>
              {rooms.map((room) => {
                const members = room.type === "private" ? privateMembers(data.reservations, room.id) : [];
                const nights = room.type === "private" ? days.map((day) => roomNight(members, day)) : [];
                return (
                <div key={room.id} className={`room-group room-${room.type}`}>
                  <div className="room-header">
                    <div>
                      <Icon name="bed" size={16} />
                      <div className="room-heading-text">
                        <strong title={room.name}>{room.name}</strong>
                        <small>{room.type === "private" ? "Privada" : "Dormitorio"}</small>
                      </div>
                    </div>
                    {days.map((day, index) => {
                      const free = room.units.filter(
                        (unit) => room.active && unit.active && !occupiedByDay[index].has(unit.id),
                      ).length;
                      const label =
                        room.type === "private"
                          ? free
                            ? "Libre"
                            : nights[index].pax ? `${nights[index].pax} PAX` : "Ocupada"
                          : `${free} de ${room.capacity} camas libres`;
                      return (
                        <span
                          key={day}
                          className={`room-day ${day === currentDay ? "is-today" : ""}`}
                          title={`${room.name} · ${shortDate(day)} · ${label} ${nights[index]?.names ?? ""}`}
                        >
                          <span className="availability-sr">
                            {shortDate(day)} · {label}
                          </span>
                          <span aria-hidden="true" className={`room-availability ${free ? "has-space" : ""}`}>
                            {room.type === "private"
                              ? label
                              : `${free}/${room.capacity}`}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                  {room.units.filter((unit) => unit.active || occupiedByDay.some((day) => day.has(unit.id))).map((unit) => (
                    <div className="calendar-row" key={unit.id}>
                      <div className="resource-name">
                        <span className={`unit-dot ${room.type}`} />
                        {room.type === "private"
                          ? "Habitación completa"
                          : unit.label}
                        {!unit.active && " · retirada"}
                      </div>
                      {days.map((day, index) => {
                        const selected =
                          selection?.unit === unit.id &&
                          day >=
                            (selection.from < selection.to
                              ? selection.from
                              : selection.to) &&
                          day <=
                            (selection.from > selection.to
                              ? selection.from
                              : selection.to);
                        return (
                          <button
                            key={day}
                            style={{ gridColumn: index + 2, gridRow: 1 }}
                            className={`calendar-cell ${day === currentDay ? "is-today" : ""} ${selected ? "selected" : ""}`}
                            disabled={!room.active || !unit.active}
                            tabIndex={occupiedByDay[index].has(unit.id) ? -1 : 0}
                            aria-label={`${room.name}, ${unit.label}, ${day}: seleccionar fecha`}
                            onPointerDown={(e) => {
                              if (e.button === 0)
                                setSelection({
                                  unit: unit.id,
                                  from: day,
                                  to: day,
                                });
                            }}
                            onPointerEnter={() => {
                              if (selection?.unit === unit.id)
                                setSelection({ ...selection, to: day });
                            }}
                            onPointerUp={() => finish(unit.id, day)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onCreate({
                                  unit_id: unit.id,
                                  check_in: day,
                                  check_out: addDays(day, 1),
                                });
                              }
                            }}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              const id = Number(
                                e.dataTransfer.getData(
                                  "text/atatau-reservation",
                                ),
                              );
                              const reservation = data.reservations.find(
                                (r) => r.id === id,
                              );
                              if (reservation)
                                void onMove(reservation, unit.id, day);
                            }}
                          />
                        );
                      })}
                      {(room.type === "private" ? privateBlocks(nights) : data.reservations
                        .flatMap((r) => !holdsRooms(r) ? [] : r.occupancy
                          .filter((span) => span.unit_id === unit.id && span.starts_on < end && span.ends_on > start)
                          .filter((span, index, all) => all.findIndex((other) => other.starts_on <= span.starts_on &&
                            other.ends_on >= span.ends_on) === index)
                          .map((span) => ({ r, span }))))
                        .map(({ r, span, night }: Block) => {
                          const combined = night && night.present.length > 1;
                          const accounts = night?.present.map((m) => m.reservation) ?? [r];
                          const accountDay = span.starts_on <= currentDay && currentDay < span.ends_on ? currentDay : span.starts_on;
                          const stateLabel = statusNames[r.status];
                          const left = Math.max(
                              0,
                              daysBetween(start, span.starts_on),
                            ),
                            right = Math.min(
                              range,
                              daysBetween(start, span.ends_on),
                            );
                          const visibleNights = days.slice(left, right);
                          const compact = (range === 21 && visibleNights.length <= 2) ||
                            (range === 14 && !!night && visibleNights.length === 1);
                          const nightStatus = (r: Reservation, day: string) => {
                            const added = r.added_guests.filter((guest) => guest.joined_on <= day);
                            const base = r.night_rates[day] ?? r.nightly_cents;
                            const rate = base === null && !added.length ? null
                              : (base ?? 0) + added.reduce((sum, guest) => sum + guest.nightly_cents, 0);
                            return rate === null
                              ? "Sin tarifa"
                              : rate === 0
                                ? "Sin cargo"
                                : r.paid_nights.includes(day)
                                  ? "Pagada"
                                  : "Con saldo";
                          };
                          const paymentStatus = (day: string) => {
                            const states = accounts.map((account) => nightStatus(account, day));
                            return states.includes("Con saldo") ? "Con saldo" : states.includes("Pagada") ? "Pagada" : states[0];
                          };
                          const moved = r.moves.length > 0;
                          const linked = r.partial_stays.length > 0 || r.private_shares.length > 0;
                          const lastUnit = night && linked ? unit.id : linked ? r.occupancy.find((item) => item.starts_on < r.check_out && item.ends_on >= r.check_out)?.original_unit_id
                            : moved ? r.moves.find((move) => move.day === r.moves.at(-1)?.day)?.unit_id : r.unit_ids[0];
                          const extendable = unit.active && !span.guest_id && lastUnit === span.original_unit_id &&
                            span.starts_on < r.check_out && span.ends_on >= r.check_out && r.status !== "checked_out";
                          const place = r.room_assignments.find((item) => item.room_id === room.id);
                          const extra = r.added_guests.find((guest) => guest.id === span.guest_id);
                          const roomPax = night?.pax ?? (linked ? paxOn(r, visibleNights[0]) : (place?.pax ?? r.pax) +
                            r.added_guests.filter((guest) => room.units.some((item) => item.id === guest.unit_id) && guest.joined_on < end).length);
                          const name = night?.names ?? extra?.name ?? r.guest_name;
                          const shortName = combined && visibleNights.length <= 3
                            ? accounts.map((account) => account.guest_name.split(/\s+/)[0]).join(" · ") : name;
                          const canOpenFolio = combined || (linked || moved || !!extra ||
                            (place?.unit_ids[0] ?? r.unit_ids[0]) === span.original_unit_id) && hasFolio.has(r.id);
                          const roomFolio = r.room_folios.find((folio) => folio.room_id === room.id);
                          const hasDebt = accounts.some((account) =>
                            (account.room_folios.find((f) => f.room_id === room.id)?.balance_cents ?? account.folio_balance_cents) > 0);
                          const staff = reservationStaff(r);
                          const responsible = staff[r.status === "checked_out" ? 2 : r.status === "in_house" ? 1 : 0];
                          const initials = responsible.name?.split(/\s+/).slice(0, 2)
                            .map((part) => [...part][0]).join("").toLocaleUpperCase("es-BO");
                          const staffDetail = staff.filter(({ name }) => name)
                            .map(({ label, name }) => `${label}: ${name}`).join(" · ");
                          const colors = visibleNights.map((day) => {
                            const status = paymentStatus(day);
                            return accounts.every((account) => account.camilo) ? "#ed6bc8" : status === "Pagada"
                              ? "#f6ac69"
                              : status === "Con saldo"
                                ? "#ffdf78"
                                : "#e8ecea";
                          });
                          const stops = colors
                            .map(
                              (color, i) =>
                                `${color} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`,
                            )
                            .join(", ");
                          return (
                            <Fragment key={`${r.id}-${span.starts_on}`}>
                            <button
                              draggable={!!unit.active && !linked && !place && !r.added_guests.length && !moved}
                              className={`reservation-block ${r.status}${extendable || canOpenFolio ? " has-actions" : ""}${visibleNights.length === 1 ? " single-night" : ""}${compact ? " compact-reservation" : ""}`}
                              style={{
                                gridColumn: `${left + 2} / ${right + 2}`,
                                background:
                                  r.status === "pending"
                                    ? "transparent"
                                    : colors.length === 1
                                    ? colors[0]
                                    : `linear-gradient(to right, ${stops})`,
                              }}
                              onClick={() => onEdit(r)}
                              onDragStart={(e) => {
                                setSelection(null);
                                e.dataTransfer.setData(
                                  "text/atatau-reservation",
                                  String(r.id),
                                );
                                e.dataTransfer.effectAllowed = "move";
                              }}
                              aria-label={`${name} · ${stateLabel} · ${roomPax} PAX${place ? ` · Grupo #${r.id}` : ""}${staffDetail ? ` · ${staffDetail}` : ""}`}
                              title={`${name} · ${stateLabel} · ${roomPax} PAX${place ? ` en ${room.name} · Grupo #${r.id} de ${r.pax} personas` : ""}\n${staffDetail}\n${visibleNights.map((day) => `${shortDate(day)}: ${paymentStatus(day)}`).join("\n")}`}
                            >
                              <span className="reservation-avatar">
                                <Icon name={place || (room.type === "private" && roomPax > 1) ? "users" : "person"} size={15} />
                              </span>
                              <span>
                                <strong>{shortName}</strong>
                                <small>
                                  {accounts.every((account) => account.camilo) && <span>A/C CAMILO · </span>}
                                  {r.status === "pending" && <span className="reservation-pending-label">Pend. </span>}
                                  {combined && <span>Compartida · </span>}
                                  {moved && <span>{span.ends_on === r.check_out ? "Traslado · " : "Anterior · "}</span>}
                                  {extra ? <span>Incorporación · </span> : place && <span>Grupo · </span>}
                                  {initials ? <span className="reservation-initials">{responsible.code}·{initials}</span>
                                    : r.status !== "pending" && (room.type === "dorm" ? "1 cama" : `${roomPax} PAX`)}
                                </small>
                              </span>
                            </button>
                            {(extendable || canOpenFolio) && <div className="reservation-actions" style={{ gridColumn: right + 1 }}>
                              {canOpenFolio && <button type="button"
                                className={hasDebt ? "folio-has-debt" : undefined}
                                aria-label={`${combined ? "Abrir hojas de consumo" : "Abrir hoja de consumo"} de ${combined || roomFolio ? room.name : r.guest_name}${hasDebt ? " · Con saldo pendiente" : ""}`}
                                title={hasDebt ? "Hoja con saldo pendiente" : "Hojas de consumo"} onClick={() => combined
                                  ? onRoom({ roomId: room.id, day: accountDay }) : onFolio(r, roomFolio?.room_id)}><Icon name="receipt" size={14} /></button>}
                              {extendable && <button type="button"
                                aria-label={`Alargar estadía de ${r.guest_name}`}
                                title="Alargar estadía" onClick={() => onExtend(r)}><Icon name="plus" size={14} /></button>}
                            </div>}
                            </Fragment>
                          );
                        })}
                    </div>
                  ))}
                </div>
              );
              })}
            </div>
          </div>
        </>
      )}
      <details className="calendar-footer">
        <summary>Leyenda e instrucciones</summary>
        <div className="legend">
          <span>＋ Alargar estadía</span>
          <span><Icon name="receipt" size={13} /> Hojas de consumo</span>
          <span>R Reserva · E Entrada · S Salida</span>
          <span><i className="legend-dot pending" /> Reserva pendiente</span>
          <span><i className="legend-dot camilo" /> A/C CAMILO</span>
          <span><Icon name="receipt" size={13} /> Rojo: hoja con saldo</span>
          <span>
            <i className="legend-dot night-paid" />
            Noche pagada
          </span>
          <span>
            <i className="legend-dot night-due" />
            Noche con saldo
          </span>
          <span>
            <i className="legend-dot gray" />
            Sin tarifa o sin cargo
          </span>
        </div>
        <p>
          Arrastra sobre días libres para reservar · Arrastra una reserva para
          moverla
        </p>
      </details>
    </section>
  );
}
