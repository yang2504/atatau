import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/UI";
import { prunePending, readSummary, summaryAlert, type SummaryItems, type SummaryKey } from "./summaryAlerts";

export const summaryTitle = {
  pax: "PAX asignados hoy", free: "Plazas disponibles",
  arrivals: "Llegadas pendientes", departures: "Salidas pendientes",
};

export function DailySummary({ day, userId, pax, capacity, free, items, onOpen }: {
  day: string;
  userId: number;
  pax: number;
  capacity: number;
  free: number;
  items: SummaryItems;
  onOpen: (summary: { key: SummaryKey; unread: string[] }) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const storageKey = `atatau.summary.${userId}`;
  const [seen, setSeen] = useState(() => {
    let saved = null;
    try { saved = localStorage.getItem(storageKey); } catch { /* Solo en memoria. */ }
    return readSummary(day, items, saved);
  });
  useEffect(() => {
    setSeen((previous) => prunePending(previous, items));
  }, [items]);
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify({ day, seen })); } catch { /* Solo en memoria. */ }
  }, [day, storageKey, seen]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (panel.current?.contains(document.activeElement)) toggle.current?.focus();
      setOpen(false);
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [open]);

  const cards = [
    { key: "pax", label: "PAX", icon: "users", value: pax, detail: `de ${capacity} plazas totales` },
    { key: "free", label: "Libres", icon: "bed", value: free, detail: "para esta noche" },
    { key: "arrivals", label: "Llegadas", icon: "arrival", value: items.arrivals.length, detail: "para hoy" },
    { key: "departures", label: "Salidas", icon: "logout", value: items.departures.length, detail: "para hoy" },
  ] as const;

  function review(key: SummaryKey) {
    setSeen((previous) => ({ ...previous, [key]: items[key] }));
    if (panel.current?.contains(document.activeElement)) toggle.current?.focus();
    setOpen(false);
    const unread = key === "arrivals" || key === "departures"
      ? items[key].filter((id) => !seen[key].includes(id)) : [];
    onOpen({ key, unread });
  }

  return <section className="daily-summary" aria-label="Resumen de hoy"
    onPointerEnter={(event) => { if (event.pointerType === "mouse" && !event.buttons) setOpen(true); }}
    onPointerLeave={(event) => {
      if (event.pointerType === "mouse" && !panel.current?.contains(document.activeElement)) setOpen(false);
    }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <div className="summary-bar">
      <button className="summary-toggle" type="button" ref={toggle} aria-expanded={open}
        aria-controls="calendar-summary" onClick={() => setOpen(!open)}>
        Resumen de hoy <Icon name="chevron" size={17} />
      </button>
      <div className="summary-counts" aria-live="polite">
        {cards.map(({ key, label, icon, value }) => {
          const alert = summaryAlert(key, seen, items);
          return <button type="button" key={key} className={alert ? "has-news" : ""}
            title={summaryTitle[key]} aria-haspopup="dialog" onClick={() => review(key)}>
            <Icon name={icon} size={18} />{label} <strong>{value}</strong>
            {alert && <span className="summary-badge">{alert}</span>}
          </button>;
        })}
      </div>
    </div>
    <div className="stats" id="calendar-summary" ref={panel} hidden={!open}>
      {cards.map(({ key, icon, value, detail }) => {
        const alert = summaryAlert(key, seen, items);
        return <button type="button" key={key} className={`stat${alert ? " has-news" : ""}`}
          onClick={() => review(key)} aria-haspopup="dialog">
          <span className="metric-icon stat-icon"><Icon name={icon} size={22} /></span>
          <span className="stat-copy">
            <span className="metric-label">{summaryTitle[key]}</span>
            <strong className="metric-value">{value}</strong>
            {alert ? <span className="summary-badge">{alert}</span> : <small>{detail}</small>}
          </span>
        </button>;
      })}
    </div>
  </section>;
}
