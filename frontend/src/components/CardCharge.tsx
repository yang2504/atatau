import { useState } from "react";
import { RoundingOptions } from "./Rounding";
import { Icon } from "./UI";
import { cardSurcharge, money, rounded, type Rounding } from "../lib/money";

export function CardCharge({ base, prefix, previousFee }: { base: number; prefix: string; previousFee?: number }) {
  const exact = base + cardSurcharge(base);
  const [mode, setMode] = useState<Rounding>(() => {
    if (previousFee === undefined || base + previousFee === exact) return "exact";
    return base + previousFee < exact ? "down" : "up";
  });
  const total = rounded(exact, mode);
  const fee = total - base;
  return (
    <div className="form-note card-charge" aria-live="polite">
      <div className="card-charge-heading">
        <Icon name="card" size={20} />
        <strong>Total con tarjeta</strong>
        <strong className="card-charge-amount">{money(total)}</strong>
      </div>
      <dl>
        <dt>Importe en caja</dt>
        <dd>{money(base)}</dd>
        <dt>{mode === "exact" ? "Comisión de tarjeta (5 %)" : "Comisión tras redondear"}</dt>
        <dd>{money(fee)}</dd>
      </dl>
      <RoundingOptions base={exact} min={base} label="Redondear total con tarjeta" mode={mode} onChange={setMode} />
      <input type="hidden" name={prefix + "_card"} value={mode} />
    </div>
  );
}
