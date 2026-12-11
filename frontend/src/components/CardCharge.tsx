import { Icon } from "./UI";
import { cardSurcharge, money } from "../lib/money";

export function CardCharge({ base }: { base: number }) {
  const fee = cardSurcharge(base);
  return (
    <div className="form-note card-charge" aria-live="polite">
      <div className="card-charge-heading">
        <Icon name="card" size={20} />
        <strong>Total con tarjeta</strong>
        <strong className="card-charge-amount">{money(base + fee)}</strong>
      </div>
      <dl>
        <dt>Importe en caja</dt>
        <dd>{money(base)}</dd>
        <dt>Comisión de tarjeta (5 %)</dt>
        <dd>{money(fee)}</dd>
      </dl>
    </div>
  );
}
