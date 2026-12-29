import { useState } from "react";
import { foreignPaymentMethods, money, rounded, type Rounding } from "../lib/money";
import { ForeignPayment, foreignFields } from "./ForeignPayment";
import { CardCharge } from "./CardCharge";
import { RoundInput, RoundingOptions } from "./Rounding";

export function paymentFields(form: FormData, method: string, prefix = "payment") {
  return {
    ...foreignFields(form, method, prefix),
    charge_rounding: form.get(prefix + "_charge") ?? undefined,
    card_rounding: form.get(prefix + "_card") ?? undefined,
  };
}

type Props = {
  base: number;
  method: string;
  prefix?: string;
  balance?: number;
  setAmount?: (amount: string) => void;
  replacing?: number;
  previousFee?: number;
};

export function PaymentOptions(props: Props) {
  if (!props.base || props.base > (props.balance ?? Infinity)) return null;
  return <Payment key={`${props.base}-${props.balance}`} {...props} />;
}

function Payment({ base, method, balance, setAmount, prefix = "payment", replacing, previousFee }: Props) {
  const [mode, setMode] = useState<Rounding>("exact");
  const full = base === balance;
  const amount = rounded(base, mode);
  return <>
    {full ? <>
      <RoundingOptions label="Redondear el cargo en Bs" base={base} mode={mode} onChange={setMode} />
      <input type="hidden" name={prefix + "_charge"} value={mode} />
      {mode !== "exact" && <p className="rounding-result" role="status">
        Importe a cobrar <strong>{money(amount)}</strong> · Ajuste {amount > base ? "+" : ""}{money(amount - base)}
      </p>}
    </> : setAmount && <RoundInput base={base} max={balance} setValue={setAmount} />}
    {foreignPaymentMethods.includes(method) && <ForeignPayment key={method} method={method} base={amount}
      prefix={prefix} replacing={replacing} adjusted={mode !== "exact"} />}
    {method === "Tarjeta" && <CardCharge key={amount} base={amount} prefix={prefix} previousFee={amount === base ? previousFee : undefined} />}
  </>;
}
