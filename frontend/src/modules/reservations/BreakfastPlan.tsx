import { addDays, daysBetween, shortDate } from "../../lib/api";
import { Icon } from "../../components/UI";

export type BreakfastChoice = "all" | "none" | string[];

export function BreakfastPlan({ start, end, value, onChange }: {
  start: string;
  end: string;
  value: BreakfastChoice;
  onChange: (choice: BreakfastChoice) => void;
}) {
  const nights = start && end ? daysBetween(start, end) : 0;
  const ready = nights > 0 && nights <= 366;
  const mornings = Array.from({ length: ready ? nights : 0 }, (_, i) => addDays(start, i + 1));
  const custom = Array.isArray(value);
  const selected = new Set(custom ? value : value === "all" ? mornings : []);
  const count = mornings.filter((day) => selected.has(day)).length;
  return <fieldset className="breakfast-plan" disabled={!ready}>
    <legend><Icon name="coffee" size={18} /> Desayunos</legend>
    {!ready ? <p>Elige la entrada y la salida para ver las mañanas disponibles.</p> : <>
      <div className="plan-options">
        <button type="button" aria-pressed={value === "none"} onClick={() => onChange("none")}>Ninguno</button>
        <button type="button" aria-pressed={value === "all"} onClick={() => onChange("all")}>Todos</button>
        <button type="button" aria-pressed={custom} onClick={() => onChange([...selected])}>Elegir días</button>
      </div>
      <p className="plan-count" aria-live="polite"><strong>{count} con desayuno</strong> · {nights - count} sin desayuno</p>
      {custom && <>
        <label className="plan-quantity">Cantidad de mañanas
          <select value={count} onChange={(e) => onChange(mornings.slice(0, Number(e.target.value)))}>
            {Array.from({ length: nights + 1 }, (_, n) => <option key={n} value={n}>{n} de {nights}</option>)}
          </select>
        </label>
        <p>La cantidad marca las primeras mañanas. Puedes cambiar las fechas aquí.</p>
        <div className="plan-dates">
          {mornings.map((day) => <label key={day}>
            <input type="checkbox" checked={selected.has(day)} aria-label={`Desayuno del ${shortDate(day, true)}`}
              onChange={(e) => {
                if (e.target.checked) selected.add(day);
                else selected.delete(day);
                onChange(mornings.filter((date) => selected.has(date)));
              }} />
            {shortDate(day, nights > 365)}
          </label>)}
        </div>
      </>}
      <p>Para todos los huéspedes. El precio se mantiene.</p>
    </>}
  </fieldset>;
}
