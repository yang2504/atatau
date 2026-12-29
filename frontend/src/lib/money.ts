const formatter = new Intl.NumberFormat("es-BO", {
  style: "currency",
  currency: "BOB",
});
const wholeFormatter = new Intl.NumberFormat("es-BO", {
  style: "currency", currency: "BOB", minimumFractionDigits: 0, maximumFractionDigits: 0,
});
export const money = (cents: number) => (cents % 100 === 0 ? wholeFormatter : formatter).format(cents / 100);
export const amountText = (amount: number) => (amount / 100).toFixed(amount % 100 === 0 ? 0 : 2);
export type Rounding = "exact" | "down" | "up";
export function rounded(amount: number, mode: Rounding) {
  return mode === "down" ? Math.floor(amount / 100) * 100 : mode === "up" ? Math.ceil(amount / 100) * 100 : amount;
}
export const paymentMethods = ["Efectivo", "QR", "Transferencia", "Tarjeta", "Otro"];
export const foreignPaymentMethods = ["Dólares", "Euros"];
export const lodgingPaymentMethods = [...paymentMethods, ...foreignPaymentMethods, "A/C CAMILO"];
export const cardSurcharge = (base: number) => Math.floor((base * 5 + 50) / 100);
export function cents(value: string) {
  if (!/^\d{1,9}([.,]\d{1,2})?$/.test(value))
    throw new Error("Ingresa un importe con hasta dos decimales.");
  const [whole, decimal = ""] = value.split(/[.,]/);
  return Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
}
