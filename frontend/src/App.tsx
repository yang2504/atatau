import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from "react";
import {
  api,
  addDays,
  daysBetween,
  roleNames,
  shortDate,
  statusNames,
  today,
} from "./lib/api";
import type { Data, Draft, Folio, Reservation, User } from "./lib/types";
import { holdsRooms, occupiedUnits, paxOn } from "./lib/lodging";
import { ErrorBox, Icon, Modal } from "./components/UI";
import { Calendar } from "./modules/calendar/Calendar";
import { ReservationForm } from "./modules/reservations/ReservationForm";
import { ReservationList } from "./modules/reservations/ReservationList";
import { ExtendStay } from "./modules/reservations/ExtendStay";
import { canMoveStay, MoveStay } from "./modules/reservations/MoveStay";
import { DollarRate } from "./components/DollarRate";
import { Rooms } from "./modules/rooms/Rooms";
import { Notes } from "./modules/notes/Notes";
import { Settings } from "./modules/settings/Settings";
import { Audit } from "./modules/settings/Audit";
import { Folios } from "./modules/folios/Folios";
import { RoomAccounts } from "./modules/folios/RoomAccounts";
import { guestUnits, type RoomDate } from "./lib/privateRooms";
import { GuestSearch } from "./modules/reservations/GuestSearch";
import { Cash } from "./modules/cash/Cash";
import { Shifts } from "./modules/cash/Shifts";
import { Pop } from "./modules/pop/Pop";
import { Breakfast } from "./modules/reservations/Breakfast";

const FolioSheet = lazy(() => import("./modules/folios/FolioSheet").then((module) => ({ default: module.FolioSheet })));

const sections = [
  { title: "Recepción", pages: [
    ["calendar", "Calendario", "calendar"],
    ["reservations", "Reservas", "clipboard"],
    ["rooms", "Habitaciones", "bed"],
    ["folios", "Hojas de consumo", "receipt"],
  ] },
  { title: "Operación", pages: [
    ["notes", "Novedades", "chat"],
    ["breakfast", "Desayunos", "coffee"],
    ["cash", "Caja", "cash"],
    ["pop", "Inventario Pub", "box"],
  ] },
  { title: "Administración", pages: [
    ["settings", "Configuración", "settings"],
    ["shifts", "Turnos", "calendar"],
    ["audit", "Auditoría", "clipboard"],
  ] },
];
const descriptions: Record<string, string> = {
  calendar: "Consulta disponibilidad, llegadas y salidas por fecha.",
  reservations: "Llegadas, estadías y salidas en un solo lugar.",
  breakfast: "Consulta a quién le corresponde desayuno cada mañana.",
  rooms: "Revisa las habitaciones, sus camas y la disponibilidad.",
  folios: "Las cuentas de cada huésped, desde su reserva.",
  notes: "Consulta la conversación y los pendientes entre turnos.",
  cash: "Consulta los movimientos y registra los cobros de recepción.",
  pop: "Controla las existencias y registra las ventas del mostrador.",
  settings: "Organiza tus canales de reserva y tu equipo.",
  shifts: "Organiza el horario semanal del equipo.",
  audit: "Consulta quién hizo cada operación y qué cambió.",
};
const blank: Data = {
  rooms: [],
  reservations: [],
  platforms: [],
  notes: [],
  folios: [],
  lodgingExchangeRate: null,
};

function Auth({
  setup,
  radmin,
  onLogin,
}: {
  setup: boolean;
  radmin: boolean;
  onLogin: (user: User) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(
        await api<User>(
          `/auth/${setup ? "setup" : "login"}`,
          Object.fromEntries(new FormData(e.currentTarget)),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-shell">
      <section className="auth-brand">
        <div className="brand">
          <img className="brand-symbol" src="/atatau-mark.png" alt="" width="44" height="44" />
          <div>
            atatau<small>HOSTEL · RECEPCIÓN</small>
          </div>
        </div>
        <div>
          <span className="eyebrow">UN LUGAR PARA RECIBIR</span>
          <h1>
            Menos papeles.
            <br />
            Más hospitalidad.
          </h1>
          <p>
            Tu hostel, sus huéspedes y cada detalle del día.
            <br />
            Todo en un mismo lugar.
          </p>
          <div className="auth-illustration">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
        <small>
          {radmin ? "Radmin VPN · Datos en la PC de recepción" : "Hecho para trabajar en tu equipo · Sin conexión a internet"}
        </small>
      </section>
      <section className="auth-form">
        <span className="eyebrow">BIENVENIDO A ATATAU</span>
        <h2>
          {setup ? "Preparemos tu recepción" : "Qué bueno verte de nuevo"}
        </h2>
        <p className="muted">
          {radmin && setup
            ? "Crea la primera cuenta desde la computadora de recepción."
            : setup
            ? "Crea el primer superadministrador para comenzar."
            : radmin ? "Inicia sesión con tu cuenta de Atatau para trabajar con los datos de recepción."
            : "Inicia sesión para organizar el día."}
        </p>
        {!(radmin && setup) && <form className="form-stack" onSubmit={submit}>
          <ErrorBox message={error} />
          {setup && (
            <label>
              Tu nombre
              <input name="name" autoComplete="name" required maxLength={100} />
            </label>
          )}
          <label>
            Usuario
            <input
              name="username"
              autoComplete="username"
              required
              maxLength={60}
            />
          </label>
          <div className="auth-password">
            <label htmlFor="login-password">Contraseña</label>
            <input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={setup ? "new-password" : "current-password"}
              minLength={setup ? 10 : 1}
              maxLength={128}
              required
            />
            <button type="button" className="icon-button" aria-controls="login-password"
              aria-label="Mostrar contraseña" aria-pressed={showPassword}
              title={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              onClick={() => setShowPassword((visible) => !visible)}>
              <Icon name={showPassword ? "eye-off" : "eye"} size={19} />
            </button>
          </div>
          {setup && (
            <p className="small muted">
              Usa una contraseña de al menos 10 caracteres. El sistema guardará
              tus datos en este equipo.
            </p>
          )}
          <button className="button primary" disabled={busy}>
            {busy ? "Un momento…" : setup ? "Comenzar" : "Entrar a recepción"}
            <Icon name="arrow" size={18} />
          </button>
        </form>}
      </section>
    </main>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null),
    [radmin, setRadmin] = useState(false),
    [setup, setSetup] = useState(false),
    [loading, setLoading] = useState(true);
  const [data, setData] = useState<Data>(blank),
    [page, setPage] = useState("calendar"),
    [error, setError] = useState("");
  const [cashHeading, setCashHeading] = useState<HTMLDivElement | null>(null);
  const [selectedFolio, setSelectedFolio] = useState<Folio | null>(null);
  const [roomDate, setRoomDate] = useState<RoomDate | null>(null);
  const [folioReservation, setFolioReservation] = useState<Reservation | null>(null);
  const [summary, setSummary] = useState<"pax" | "free" | "arrivals" | "departures" | null>(null);
  const [calendarExpanded, setCalendarExpanded] = useState(false);
  const [extending, setExtending] = useState<Reservation | null>(null);
  const [moving, setMoving] = useState<{ reservation: Reservation; extend: boolean } | null>(null);
  const [editor, setEditor] = useState<{
    reservation?: Reservation;
    draft?: Draft;
  } | null>(null);
  const refresh = useCallback(async () => {
    const [rooms, reservations, platforms, notes, folios, exchange] = await Promise.all([
      api<Data["rooms"]>("/rooms"),
      api<Data["reservations"]>("/reservations"),
      api<Data["platforms"]>("/platforms"),
      api<Data["notes"]>("/notes"),
      api<Data["folios"]>("/folios"),
      api<{ scaled_rate: number | null }>("/lodging-exchange-rate"),
    ]);
    setData({ rooms, reservations, platforms, notes, folios, lodgingExchangeRate: exchange.scaled_rate });
  }, []);
  useEffect(() => {
    void api<{ setupRequired: boolean; radmin: boolean; user: User | null }>("/auth/status")
      .then((s) => {
        setRadmin(s.radmin);
        setSetup(s.setupRequired);
        setUser(s.user);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (user) void refresh().catch((e) => setError(e.message));
  }, [user, refresh]);
  useEffect(() => {
    if (!user) return;
    let day = today(new Date(Date.now() - 35_000));
    const timer = window.setInterval(() => {
      const current = today(new Date(Date.now() - 35_000));
      if (current === day) return;
      day = current;
      void refresh().catch((error) => setError(error.message));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [user, refresh]);
  useEffect(() => {
    if (!user || page !== "notes") return;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const notes = await api<Data["notes"]>("/notes");
        if (active) setData((current) => ({ ...current, notes }));
      } catch (error) {
        if (active) setError((error as Error).message);
      }
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [page, user]);
  async function onSaved() {
    await refresh();
    setError("");
  }
  function openReservationFolios(reservation: Reservation, roomId?: number) {
    const folios = data.folios.filter((folio) => folio.reservation_id === reservation.id &&
      (roomId === undefined || folio.assigned_room_id === roomId));
    if (!folios.length) return;
    if (roomId === undefined) setEditor(null);
    if (folios.length === 1) setSelectedFolio(folios[0]);
    else setFolioReservation(reservation);
  }
  async function move(r: Reservation, unit: number, date: string) {
    if (r.status === "in_house" && canMoveStay(r)) {
      setMoving({ reservation: r, extend: false });
      return;
    }
    if (r.room_assignments.length || r.added_guests.length || r.moves.length) {
      setEditor({ reservation: r });
      return;
    }
    if (r.unit_ids.length !== 1) {
      setEditor({ reservation: r });
      setError(
        "Para mover una reserva de varias camas, selecciona todas las camas en el formulario.",
      );
      return;
    }
    try {
      await api(
        `/reservations/${r.id}`,
        {
          ...r,
          unit_ids: [unit],
          check_in: date,
          check_out: addDays(date, daysBetween(r.check_in, r.check_out)),
        },
        "PUT",
      );
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function logout() {
    try {
      await api("/auth/logout", {});
      setUser(null);
      setData(blank);
      setPage("calendar");
      setEditor(null);
      setSelectedFolio(null);
      setRoomDate(null);
      setFolioReservation(null);
      setSummary(null);
      setExtending(null);
      setMoving(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (loading) return <div className="loading">Preparando recepción…</div>;
  if (!user)
    return (
      <>
        <ErrorBox message={error} />
        <Auth
          setup={setup}
          radmin={radmin}
          onLogin={(u) => {
            setUser(u);
            setSetup(false);
            setError("");
          }}
        />
      </>
    );
  const day = today(),
    active = data.reservations.filter(
      (r) => holdsRooms(r) && r.check_in <= day && r.check_out > day,
    );
  const units = data.rooms.filter((r) => r.active).flatMap((r) => r.units.filter((unit) => unit.active)),
    occupied = new Set(data.reservations.flatMap((r) => occupiedUnits(r, day, addDays(day, 1))));
  const accountRoom = roomDate && data.rooms.find((room) => room.id === roomDate.roomId);
  const extensionUnits = extending && guestUnits(extending, addDays(extending.check_out, -1));
  const capacity = data.rooms
    .filter((r) => r.active)
    .reduce((sum, r) => sum + r.capacity, 0);
  const freeUnits = units.filter((u) => !occupied.has(u.id));
  const free = freeUnits.reduce((sum, u) => sum + u.capacity, 0);
  const pax = active.reduce((sum, r) => sum + paxOn(r, day), 0),
    pending = data.notes.filter((n) => !n.resolved);
  const arrivals = data.reservations.filter(
    (r) => r.check_in === day && (r.status === "pending" || r.status === "confirmed"),
  );
  const departures = data.reservations.filter(
    (r) => r.check_out === day && r.status === "in_house",
  );
  const summaryTitle = {
    pax: "PAX asignados hoy", free: "Plazas disponibles",
    arrivals: "Llegadas pendientes", departures: "Salidas pendientes",
  };
  const summaryReservations = summary === "arrivals" ? arrivals : summary === "departures" ? departures : active;
  const section = sections.find((section) => section.pages.some(([key]) => key === page))!;
  const [, title, pageIcon] = section.pages.find(([key]) => key === page)!;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace-content">Ir al contenido</a>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-symbol" src="/atatau-mark.png" alt="" width="44" height="44" />
          <div>
            atatau<small>HOSTEL · RECEPCIÓN</small>
          </div>
        </div>
        <nav aria-label="Navegación principal">
          {sections.filter(({ title }) => title !== "Administración" || user.role !== "receptionist").map(({ title, pages }) => (
            <div className="nav-group" key={title}>
              <p className="workspace-label">{title}</p>
              {pages.map(([key, label, icon]) => (
                <button
                  key={key}
                  type="button"
                  aria-label={label}
                  aria-current={page === key ? "page" : undefined}
                  title={label}
                  className={page === key ? "active" : ""}
                  onClick={() => {
                    setPage(key);
                    window.scrollTo(0, 0);
                  }}
                >
                  <Icon name={icon} size={19} />
                  <span>{label}</span>
                  {key === "notes" && pending.length > 0 && (
                    <b aria-label={`${pending.length} pendientes`}>{pending.length}</b>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-indicator">
            <i />
            {radmin ? <>Radmin VPN<small>Datos en recepción</small></>
              : <>Operación local<small>Tus datos, en este equipo</small></>}
          </div>
          <div className="user-panel">
            <span className="avatar">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <strong>{user.name}</strong>
              <small>{roleNames[user.role]}</small>
            </div>
            <button
              className="icon-button"
              onClick={() => void logout()}
              aria-label="Cerrar sesión"
            >
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>
      <main className={page === "calendar" ? "main calendar-page" : "main"}>
        <header className="topbar">
          <div className="breadcrumb">
            {section.title} <Icon name="chevron" size={13} /> <strong>{title}</strong>
          </div>
          <GuestSearch data={data}
            onRoom={setRoomDate}
            onReservation={(reservation) => setEditor({ reservation })}
            onFolio={setSelectedFolio}
          />
          <DollarRate canEdit={user.role !== "receptionist"} />
          <div className="topbar-date">
            <Icon name="calendar" size={17} />
            {new Intl.DateTimeFormat("es-BO", {
              weekday: "short",
              day: "numeric",
              month: "long",
              timeZone: "America/La_Paz",
            }).format(new Date())}
          </div>
        </header>
        <div className="page-content" id="workspace-content" tabIndex={-1}>
          <div className={page === "cash" ? "page-heading cash-heading" : "page-heading"} hidden={page === "calendar"}>
            <div className="page-heading-main">
              <span className="page-icon"><Icon name={pageIcon} size={25} /></span>
              <div>
                <h1>{title}</h1>
                <p>{descriptions[page]}</p>
              </div>
            </div>
            {page === "cash" && <div className="cash-heading-summary" ref={setCashHeading} />}
            {(page === "calendar" || page === "reservations") && <button
              className="button primary"
              onClick={() => setEditor({})}
              disabled={!data.rooms.some((r) => r.active)}
            >
              <Icon name="plus" size={18} />
              Nueva reserva
            </button>}
          </div>
          <ErrorBox message={error} />
          {page === "calendar" && (
            <>
              <div className="stats" id="calendar-summary" hidden={calendarExpanded}>
                <Stat
                  label={summaryTitle.pax}
                  value={String(pax)}
                  detail={`de ${capacity} plazas totales`}
                  icon="users"
                  onClick={() => setSummary("pax")}
                />
                <Stat
                  label={summaryTitle.free}
                  value={String(free)}
                  detail="para reservar esta noche"
                  icon="bed"
                  onClick={() => setSummary("free")}
                />
                <Stat
                  label={summaryTitle.arrivals}
                  value={String(arrivals.length).padStart(2, "0")}
                  detail="reservas para hoy"
                  icon="arrival"
                  onClick={() => setSummary("arrivals")}
                />
                <Stat
                  label={summaryTitle.departures}
                  value={String(departures.length).padStart(2, "0")}
                  detail="reservas para hoy"
                  icon="logout"
                  onClick={() => setSummary("departures")}
                />
              </div>
              <Calendar
                data={data}
                expanded={calendarExpanded}
                onToggleExpanded={() => setCalendarExpanded((current) => !current)}
                onNew={() => setEditor({})}
                onCreate={(draft) => setEditor({ draft })}
                onEdit={(reservation) => setEditor({ reservation })}
                onExtend={setExtending}
                onFolio={openReservationFolios}
                onRoom={setRoomDate}
                onMove={move}
                onRooms={() => setPage("rooms")}
              />
            </>
          )}
          {page === "rooms" && (
            <Rooms data={data} user={user} onSaved={onSaved} onRoom={setRoomDate} />
          )}
          <div hidden={page !== "notes"} key={user.id}>
            <Notes data={data} user={user} onSaved={onSaved} active={page === "notes"} />
          </div>
          {page === "cash" && <Cash user={user} revision={data} summaryTarget={cashHeading} onReservation={(id) => {
            const reservation = data.reservations.find((item) => item.id === id);
            if (reservation) openReservationFolios(reservation);
          }} />}
          {page === "shifts" && user.role !== "receptionist" && <Shifts />}
          {page === "audit" && user.role !== "receptionist" && <Audit />}
          {page === "breakfast" && <Breakfast reservations={data.reservations} />}
          {page === "pop" && <Pop user={user} data={data} onSaved={onSaved} />}
          {page === "settings" && user.role !== "receptionist" && (
            <Settings data={data} user={user} onSaved={onSaved} onUserChanged={setUser} onPasswordChanged={logout} />
          )}
          {page === "folios" && (
            <Folios data={data} onOpen={setSelectedFolio} onRoom={setRoomDate} />
          )}
          {page === "reservations" && <ReservationList reservations={data.reservations} rooms={data.rooms}
            day={day} onEdit={(reservation) => setEditor({ reservation })} />}
          <footer className="page-footer">
            HOSTEL ATATAU{" "}
            <span>
              Un espacio para recibir, una forma más simple de organizar.
            </span>
          </footer>
        </div>
      </main>
      {summary && <Modal title={summaryTitle[summary]} onClose={() => setSummary(null)}>
        <p className="summary-date">{shortDate(day, true)}</p>
        {summary === "free" ? freeUnits.length ? (
          <ul className="summary-places">
            {freeUnits.map((unit) => {
              const room = data.rooms.find((item) => item.id === unit.room_id);
              return <li key={unit.id}>
                <strong>{room?.name}</strong>
                <span>{unit.label} · {unit.capacity} {unit.capacity === 1 ? "plaza" : "plazas"}</span>
              </li>;
            })}
          </ul>
        ) : <p>No hay plazas disponibles para esta noche.</p> : summaryReservations.length ? (
          <div className="agenda-list summary-reservations">
            {summaryReservations.map((reservation) => {
              const relevantDay = day === reservation.check_out ? addDays(day, -1) : day;
              const assigned = guestUnits(reservation, relevantDay);
              const places = data.rooms.flatMap((room) => {
                const units = room.units.filter((unit) => assigned.has(unit.id));
                return units.length ? [room.type === "dorm"
                  ? `${room.name} (${units.map((unit) => unit.label).join(", ")})` : room.name] : [];
              });
              return <button type="button" key={reservation.id} onClick={() => {
                setSummary(null);
                setEditor({ reservation });
              }}>
                <span className="summary-guest">
                  <strong>{reservation.guest_name} · #{reservation.id}</strong>
                  <small>{[...places, `${paxOn(reservation, day)} PAX`].join(" · ")}</small>
                  <small>{shortDate(reservation.check_in)} → {shortDate(reservation.check_out)}
                    {summary === "arrivals" && reservation.arrival_time && ` · Llegada prevista ${reservation.arrival_time}`}</small>
                  {reservation.guests.length > 1 && <small>
                    Huéspedes · {reservation.guests.map((guest) => guest.name).join(", ")}
                  </small>}
                </span>
                <span className={`tag ${reservation.status}`}>
                  {reservation.status === "pending" ? "Por confirmar" : statusNames[reservation.status]}
                </span>
              </button>;
            })}
          </div>
        ) : <p>No hay registros para hoy.</p>}
      </Modal>}
      {folioReservation && <Modal title={`Hojas de consumo · Reserva #${folioReservation.id}`}
        onClose={() => setFolioReservation(null)}>
        <div className="agenda-list summary-reservations">
          {data.folios.filter((folio) => folio.reservation_id === folioReservation.id).map((folio) =>
            <button type="button" key={folio.id} onClick={() => {
              setFolioReservation(null);
              setSelectedFolio(folio);
            }}>
              <Icon name="receipt" size={17} />
              <span><strong>{folio.title}</strong><small>Hoja #{folio.id}{folio.room_pax === null ? "" : ` · ${folio.room_pax} PAX`}</small></span>
            </button>)}
        </div>
      </Modal>}
      {selectedFolio && (
        <Suspense fallback={<Modal title="Abriendo hoja de consumo…" onClose={() => setSelectedFolio(null)}><p role="status">Cargando…</p></Modal>}>
          <FolioSheet
            key={selectedFolio.id}
            onRoom={setRoomDate}
            folio={selectedFolio}
            data={data}
            onClose={() => setSelectedFolio(null)}
            onSaved={onSaved}
          />
        </Suspense>
      )}
      {roomDate && accountRoom && <RoomAccounts data={data} room={accountRoom} day={roomDate.day}
        onClose={() => setRoomDate(null)} onOpen={(folio) => {
          setRoomDate(null);
          setSelectedFolio(folio);
        }} />}
      {editor && (
        <ReservationForm
          data={data}
          canReverseNoShow={user.role === "superadmin"}
          reservation={editor.reservation}
          draft={editor.draft}
          onOpenFolio={editor.reservation && data.folios.some((folio) => folio.reservation_id === editor.reservation?.id)
            ? openReservationFolios : undefined}
          onClose={() => setEditor(null)}
          onMove={editor.reservation && canMoveStay(editor.reservation) ? (reservation) => {
            setEditor(null);
            setMoving({ reservation, extend: reservation.check_out === today() });
          } : undefined}
          onSaved={onSaved}
        />
      )}
      {extending && <ExtendStay
        reservation={extending}
        rooms={data.rooms.filter((room) => room.units.some((unit) => extensionUnits?.has(unit.id)))}
        onMove={canMoveStay(extending) ? () => {
          setExtending(null);
          setMoving({ reservation: extending, extend: true });
        } : undefined}
        onClose={() => setExtending(null)}
        onSaved={onSaved}
      />}
      {moving && <MoveStay {...moving} data={data} onSaved={onSaved} onClose={() => setMoving(null)} />}
    </div>
  );
}
function Stat({
  label,
  value,
  detail,
  icon,
  onClick,
}: {
  label: string;
  value: string;
  detail: string;
  icon: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="panel metric-card stat" onClick={onClick} aria-haspopup="dialog">
      <span className="metric-icon stat-icon">
        <Icon name={icon} size={24} />
      </span>
      <span className="stat-copy">
        <span className="metric-label">{label}</span>
        <strong className="metric-value">{value}</strong>
        <small>{detail}</small>
      </span>
    </button>
  );
}
