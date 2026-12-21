import { Icon, Modal } from "../../components/UI";
import { shortDate } from "../../lib/api";
import { money } from "../../lib/money";
import { roomAccounts, type OpenRoom } from "../../lib/privateRooms";
import type { Data, Folio, Room } from "../../lib/types";

export function RoomLink({ data, room, day, onRoom, sharedOnly, disabled }: {
  data: Data; room: Room; day: string; onRoom: OpenRoom; sharedOnly?: boolean; disabled?: boolean;
}) {
  const { names, accounts, present, pax, due } = roomAccounts(data, room, day);
  if (!accounts.length || (sharedOnly && present.length < 2)) return null;
  return <button type="button" className="room-link" disabled={disabled}
    onClick={() => onRoom({ roomId: room.id, day })}>
    <span><strong>{room.name} · {pax} PAX</strong><small>{names}</small></span>
    <span className={due > 0 ? "room-due" : ""}>
      <Icon name="receipt" size={17} /> {accounts.length === 1 ? "Ver hoja" : `Ver ${accounts.length} hojas`}
      {due > 0 && " · Con saldo"}
    </span>
  </button>;
}

export function RoomAccounts({ data, room, day, onOpen, onClose }: {
  data: Data;
  room: Room;
  day: string;
  onOpen: (folio: Folio) => void;
  onClose: () => void;
}) {
  const { pax, accounts, due } = roomAccounts(data, room, day);
  return <Modal title={`Hojas de consumo · ${room.name}`} onClose={onClose} className="room-accounts">
    <div className="room-account-summary">
      <span><Icon name="users" size={19} /> {pax} de {room.capacity} PAX</span>
      <span>Noche del {shortDate(day, true)}</span>
    </div>
    <p className="muted">Cada hoja conserva sus pagos. El saldo incluye toda la estadía y los consumos.</p>
    {accounts.map(({ folio, stay, reservation, due }) => (
      <button key={folio.id} type="button" className={`room-account${due > 0 ? " due" : ""}`}
        onClick={() => onOpen(folio)}>
        <span>
          <strong>{folio.title === `Grupo de ${reservation.guest_name}` ? reservation.guest_name : folio.title}</strong>
          {!folio.title.includes(reservation.guest_name) && <small>Titular · {reservation.guest_name}</small>}
          <small>{stay.shared && reservation.private_shares.some((s) => s.reservation_id === reservation.id) &&
            "Traslado · "}{folio.guest_id ? 1 : stay.pax} PAX · Hoja #{folio.id} · Reserva #{reservation.id}</small>
          <small>Salida el {shortDate(reservation.check_out)}{reservation.room_assignments.length > 0 &&
            !folio.assigned_room_id && " · Cuenta de todo el grupo"}</small>
        </span>
        <span className="room-account-status">
          <strong>{due > 0 ? `Debe ${money(due)}` : "Sin saldo"}</strong>
          <span>Abrir hoja <Icon name="arrow" size={16} /></span>
        </span>
      </button>
    ))}
    {accounts.length > 0 && <div className="room-account-total">
      <span>Saldo de las hojas</span><strong>{money(due)}</strong>
    </div>}
  </Modal>;
}
