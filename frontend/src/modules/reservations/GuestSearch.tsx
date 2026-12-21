import { useState } from "react";
import { Icon } from "../../components/UI";
import { shortDate, today } from "../../lib/api";
import type { OpenRoom } from "../../lib/privateRooms";
import { RoomLink } from "../folios/RoomAccounts";
import {
  folioMatches,
  nameMatches,
  reservationMatches,
} from "../../lib/guestSearch";
import type { Data, Folio, Reservation } from "../../lib/types";

export function GuestSearch({
  data,
  onReservation,
  onFolio,
  onRoom,
}: {
  data: Data;
  onReservation: (reservation: Reservation) => void;
  onFolio: (folio: Folio) => void;
  onRoom: OpenRoom;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  function select(work: () => void) {
    setOpen(false);
    setQuery("");
    work();
  }
  const day = today();
  const rooms = query.trim() ? data.rooms.filter((room) => room.type === "private" &&
    nameMatches(query, room.name) && data.reservations.some((r) => r.status === "in_house" &&
      r.private_stays.some((s) => s.room_id === room.id && s.starts_on <= day && day < s.ends_on))) : [];
  const reservations = query.trim()
    ? data.reservations.filter((reservation) =>
        reservationMatches(query, reservation),
      )
    : [];
  const byId = new Map(
    data.reservations.map((reservation) => [reservation.id, reservation]),
  );
  const folios = query.trim()
    ? data.folios.filter((folio) =>
        folioMatches(query, folio, byId.get(folio.reservation_id)),
      )
    : [];
  return (
    <div className="guest-search" role="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.querySelector("input")?.focus();
          setOpen(false);
        }
      }}>
        <label className="guest-search-field">
          <Icon name="search" />
          <input
            aria-label="Buscar huésped por nombre o apellido o buscar habitación"
            type="search"
            placeholder="Huésped o habitación…"
            value={query}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
          />
        </label>
      {open && <div className="panel form-stack guest-search-popover">
        <p className="muted" role="status">
          {query.trim()
            ? rooms.length + reservations.length + folios.length
              ? [rooms.length ? `Privadas ocupadas · ${rooms.length}` : "", reservations.length ? `Reservas · ${reservations.length}` : "",
                folios.length ? `Hojas · ${folios.length}` : ""].filter(Boolean).join("  |  ")
              : "No se encontraron huéspedes ni privadas ocupadas."
            : "Busca por huésped o por el nombre o número de una privada ocupada hoy."}
        </p>
        {rooms.map((room) => <RoomLink key={room.id} data={data} room={room} day={day}
          onRoom={(date) => select(() => onRoom(date))} />)}
        {reservations.length > 0 && (
          <section>
            <h3>Reservas</h3>
            <ul className="guest-results">
              {reservations.map((reservation) => (
                <li key={reservation.id}>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => select(() => onReservation(reservation))}
                  >
                    {reservation.guest_name} · #{reservation.id} ·{" "}
                    {shortDate(reservation.check_in)} →{" "}
                    {shortDate(reservation.check_out)}
                  </button>
                  {reservation.guests
                    .filter(
                      (guest) =>
                        guest.name !== reservation.guest_name &&
                        nameMatches(query, guest.name),
                    )
                    .map((guest) => (
                      <small key={guest.id} className="cell-sub">
                        Acompañante · {guest.name}
                      </small>
                    ))}
                </li>
              ))}
            </ul>
          </section>
        )}
        {folios.length > 0 && (
          <section>
            <h3>Hojas de consumo</h3>
            <ul className="guest-results">
              {folios.map((folio) => (
                <li key={folio.id}>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => select(() => onFolio(folio))}
                  >
                    {folio.title} · Hoja #{folio.id}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>}
    </div>
  );
}
