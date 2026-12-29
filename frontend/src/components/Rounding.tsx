import { money, rounded, type Rounding } from "../lib/money";

type Props = {
  base: number;
  label: string;
  min?: number;
  max?: number;
  mode?: Rounding;
  onChange: (mode: Rounding, amount: number) => void;
};

export function RoundingOptions({ base, label, min = 1, max = Infinity, mode, onChange }: Props) {
  if (base <= 0 || base % 100 === 0) return null;
  const choices: [Rounding, string][] = [["down", "Abajo"], ["up", "Arriba"]];
  if (mode) choices.unshift(["exact", "Exacto"]);
  return <fieldset className="rounding-options">
    <legend>{label}</legend>
    <div>
      {choices.map(([key, text]) => {
        const value = rounded(base, key);
        return <button type="button" key={key} disabled={value < min || value > max}
          aria-pressed={mode ? mode === key : undefined} onClick={() => onChange(key, value)}>
          {text}<strong>{money(value)}</strong>
        </button>;
      })}
    </div>
  </fieldset>;
}

// Para campos libres se sustituye el texto, sin modificar el precio de la deuda.
export function RoundInput({ base, max, setValue, label = "Redondear importe" }: {
  base: number; max?: number; setValue: (value: string) => void; label?: string;
}) {
  return <RoundingOptions base={base} label={label} max={max} onChange={(_, amount) => setValue(String(amount / 100))} />;
}
