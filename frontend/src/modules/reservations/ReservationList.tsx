import { useRef, useState } from "react";
import { Empty, Icon } from "../../components/UI";
import { daysBetween, shortDate, statusNames } from "../../lib/api";
import { nameMatches, reservationMatches } from "../../lib/guestSearch";
import { paxOn } from "../../lib/lodging";
import { guestUnits, privateMembers, roomNight } from "../../lib/privateRooms";
import type { Reservation, Room } from "../../lib/types";

const pageSize = 10;
const filters = [
  { key: "all", label: "Todas" },
  { key: "in_house", label: "En casa" },
  { key: "booked", label: "Reservas" },
  { key: "out", label: "Salidas" },
  { key: "cancelled", label: "Canceladas" },
  { key: "no_show", label: "No show" },
] as const;
type Filter = typeof filters[number]["key"];

function isDepartureDue(reservation: Reservation, day: string) {
  return reservation.status === "in_house" && reservation.check_out <= day;
}

function matchesFilter(reservation: Reservation, filter: Filter, day: string) {
  if (filter === "all") return true;
  if (filter === "booked") return reservation.status === "pending" || reservation.status === "confirmed";
  if (filter === "out") return reservation.status === "checked_out" || isDepartureDue(reservation, day);
  return reservation.status === filter;
}

export function ReservationList({ reservations, rooms, day, onEdit }: {
  reservations: Reservation[];
  rooms: Room[];
  day: string;
  onEdit: (reservation: Reservation) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [requestedPage, setPage] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const matched = reservations.filter((reservation) =>
    reservationMatches(query, reservation) || nameMatches(query, reservation.platform_name));
  const results = matched.filter((reservation) => matchesFilter(reservation, filter, day));
  results.sort((a, b) => filter === "out"
    ? Number(isDepartureDue(b, day)) - Number(isDepartureDue(a, day)) ||
      b.check_out.localeCompare(a.check_out) || b.id - a.id
    : b.check_in.localeCompare(a.check_in) || b.id - a.id);
  const lastPage = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.min(requestedPage, lastPage);
  const start = (page - 1) * pageSize;
  const pageRows = results.slice(start, start + pageSize);
  function goToPage(nextPage: number) {
    setPage(nextPage);
    heading.current?.focus();
  }

  return <section className="panel reservation-list" aria-labelledby="reservation-list-title">
    <header className="reservation-list-controls">
      <div className="reservation-list-heading">
        <h2 id="reservation-list-title" tabIndex={-1} ref={heading}>Todas las reservas</h2>
        <label className="reservation-list-search">
          <Icon name="search" size={19} />
          <input type="search" aria-label="Buscar reservas" placeholder="Buscar huésped o plataforma…"
            value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
        </label>
      </div>
      <div className="tabs reservation-list-filters" role="group" aria-label="Filtrar reservas por estado">
        {filters.map(({ key, label }) => (
          <button key={key} type="button" aria-pressed={filter === key}
            onClick={() => { setFilter(key); setPage(1); }}>
            {label} <span>{matched.filter((reservation) => matchesFilter(reservation, key, day)).length}</span>
          </button>
        ))}
      </div>
    </header>
    {!reservations.length ? <Empty title="Aún no hay reservas">
      <p>Selecciona fechas en el calendario para crear una reserva.</p>
    </Empty> : !pageRows.length ? <Empty title="No se encontraron reservas">
      <button type="button" className="button secondary" onClick={() => { setFilter("all"); setQuery(""); setPage(1); }}>
        Limpiar filtros
      </button>
    </Empty> : <>
      <table className="reservation-list-table" role="table" aria-label="Listado de reservas">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">Huésped</th>
          <th role="columnheader" scope="col">Estadía</th>
          <th role="columnheader" scope="col">Habitación / camas</th>
          <th role="columnheader" scope="col">Estado</th>
          <th role="columnheader" scope="col">Acción</th>
        </tr></thead>
        <tbody role="rowgroup">
          {pageRows.map((reservation) => {
            const { check_in: arrival, check_out: departure, room_assignments: assignments } = reservation;
            const nights = daysBetween(arrival, departure);
            const current = reservation.status === "in_house" && arrival <= day && day < departure;
            const unitIds = guestUnits(reservation, current ? day : undefined);
            const links = reservation.partial_stays;
            return <tr key={reservation.id} role="row">
              <td role="cell" className="reservation-list-guest">
                <strong>{reservation.guest_name}</strong>
                <small className="cell-sub">{assignments.length ? "Grupo" : "Reserva"} #{reservation.id}</small>
                {!!links.length && <small className="cell-sub">Vinculada a {links
                  .map((split) => `#${split.child_id === reservation.id ? split.source_id : split.child_id}`).join(", ")}</small>}
                {!!reservation.private_shares.length && <small className="cell-sub">Habitación compartida</small>}
                <small className="cell-sub">{reservation.platform_name}</small>
              </td>
              <td role="cell" className="reservation-list-stay">
                <span className="reservation-list-mobile-label">Estadía</span>
                <span>{shortDate(arrival, true)} → {shortDate(departure, true)}</span>
                <small className="cell-sub">{nights} {nights === 1 ? "noche" : "noches"} · {paxOn(reservation, day)} PAX</small>
                <small className="cell-sub">{reservation.breakfast ? "Con desayuno" : reservation.breakfast_days.length ? `${reservation.breakfast_days.length} de ${nights} con desayuno` : "Sin desayuno"}</small>
              </td>
              <td role="cell" className="reservation-list-rooms">
                <span className="reservation-list-mobile-label">Habitación / camas</span>
                {rooms.map((room) => {
                  const units = room.units.filter((unit) => unitIds.has(unit.id));
                  if (!units.length) return null;
                  const guests = assignments.find((place) => place.room_id === room.id)?.pax;
                  const night = current && room.type === "private" ? roomNight(privateMembers(reservations, room.id), day) : null;
                  return <div key={room.id}>
                    {room.name}{guests !== undefined && ` · ${guests} PAX`}
                    <small className="cell-sub">{room.type === "dorm" ? units.map((unit) => unit.label).join(", ")
                      : night && night.present.length > 1 ? `Compartida · ${night.pax} PAX en total` : "Privada"}</small>
                  </div>;
                })}
              </td>
              <td role="cell" className="reservation-list-status">
                <span className={`tag ${isDepartureDue(reservation, day) ? "pending" : reservation.status}`}>
                  {isDepartureDue(reservation, day) ? "Salida pendiente" : statusNames[reservation.status]}
                </span>
                {reservation.checked_in_by_name && <small className="cell-sub">Recibió {reservation.checked_in_by_name}</small>}
              </td>
              <td role="cell" className="reservation-list-edit">
                <button type="button" className="button secondary compact"
                  aria-label={`${reservation.status === "no_show" ? "Ver" : "Editar"} reserva #${reservation.id} de ${reservation.guest_name}`}
                  onClick={() => onEdit(reservation)}>{reservation.status === "no_show" ? "Ver" : <><Icon name="pencil" size={16} /> Editar</>}</button>
              </td>
            </tr>;
          })}
        </tbody>
      </table>
      <nav className="reservation-list-pagination" aria-label="Paginación de reservas">
        <p role="status">{start + 1}–{start + pageRows.length} de {results.length} {results.length === 1 ? "reserva" : "reservas"}</p>
        {lastPage > 1 && <div className="row-actions">
          <button type="button" className="button secondary compact" disabled={page === 1}
            onClick={() => goToPage(page - 1)}>Anterior</button>
          <span>Página {page} de {lastPage}</span>
          <button type="button" className="button secondary compact" disabled={page === lastPage}
            onClick={() => goToPage(page + 1)}>Siguiente</button>
        </div>}
      </nav>
    </>}
  </section>;
}
