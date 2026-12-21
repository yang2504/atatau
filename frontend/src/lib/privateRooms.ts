import { holdsRooms } from "./lodging";
import type { Data, Folio, Reservation, Room } from "./types";

export type RoomDate = { roomId: number; day: string };
export type OpenRoom = (date: RoomDate) => void;
type Member = { reservation: Reservation; stay: Reservation["private_stays"][number] };

// Para ubicar huéspedes. La disponibilidad se sigue validando por ocupación física.
export function guestUnits(reservation: Reservation, day?: string) {
  const ids = new Set<number>();
  for (const span of [...reservation.occupancy, ...reservation.private_stays]) {
    if (!day || (span.starts_on <= day && day < span.ends_on && day < reservation.check_out))
      ids.add(span.unit_id);
  }
  return ids;
}

export function privateMembers(reservations: Reservation[], roomId: number) {
  return reservations.flatMap((reservation) => !holdsRooms(reservation) ? [] :
    reservation.private_stays.filter((stay) => stay.room_id === roomId)
      .map((stay) => ({ reservation, stay })))
    .sort((a, b) => Number(a.stay.shared) - Number(b.stay.shared));
}

export function roomNight(members: Member[], day: string) {
  const present = members.filter(({ stay }) => stay.starts_on <= day && day < stay.ends_on);
  return {
    day,
    present,
    pax: present.reduce((n, member) => n + member.stay.pax, 0),
    names: present.map(({ reservation }) => reservation.guest_name).join(" · "),
  };
}

export function roomAccounts(data: Data, room: Room, day: string) {
  const night = roomNight(privateMembers(data.reservations, room.id), day);
  const accounts = night.present.flatMap(({ reservation, stay }) =>
    data.folios.filter((f) => f.reservation_id === reservation.id &&
      (f.assigned_room_id === null || f.assigned_room_id === room.id) &&
      (!f.joined_on || (f.joined_on <= day && f.extra_unit_id === stay.unit_id)))
      .map((folio) => ({ folio, reservation, stay, due: reservation.folio_balances[folio.id] })));
  return { ...night, accounts, due: accounts.reduce((n, row) => n + row.due, 0) };
}

// Conservar el alojamiento anterior en la búsqueda, incluso si el traslado no
// genera otra asignación física en la privada de destino.
export function folioLocations(folio: Folio, r: Reservation | undefined, rooms: Room[]) {
  return rooms.flatMap((room) => {
    if (folio.assigned_room_id !== null && room.id !== folio.assigned_room_id) return [];
    const units = room.units.filter((u) => room.type === "private"
      ? r?.private_stays.some((s) => s.unit_id === u.id)
      : r?.occupancy.some((s) => s.unit_id === u.id && (!folio.extra_unit_id || s.guest_id === folio.guest_id)));
    if (!units.length && (r || room.id !== folio.room_id)) return [];
    return [{ room, units }];
  });
}
