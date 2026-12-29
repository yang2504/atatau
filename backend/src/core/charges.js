import { choice, fail } from "./validation.js";

export const paymentMethods = ["Efectivo", "QR", "Transferencia", "Tarjeta", "Otro"];
export const foreignPaymentMethods = ["Dólares", "Euros"];
export const lodgingPaymentMethods = [...paymentMethods, ...foreignPaymentMethods, "A/C CAMILO"];

export function roundBolivianos(amount, rounding = "exact") {
  choice(rounding, ["exact", "down", "up"], "Redondeo");
  if (rounding === "exact") return amount;
  const result = rounding === "up" ? Math.ceil(amount / 100) * 100 : Math.floor(amount / 100) * 100;
  if (!result) fail("El importe redondeado debe ser mayor a cero.");
  return result;
}

export function cardSurcharge(base, method, rounding = "exact") {
  if (method !== "Tarjeta") {
    if (rounding !== "exact") fail("Solo se puede redondear el total con tarjeta en pagos con tarjeta.");
    return 0;
  }
  const fee = Math.floor((base * 5 + 50) / 100);
  const total = roundBolivianos(base + fee, rounding);
  if (total < base) fail("El total con tarjeta no puede ser menor al importe base.");
  return total - base;
}

export function localDay(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/La_Paz" }).format(now);
}
