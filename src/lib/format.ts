/** Formatos para Argentina: DD/MM/AAAA, moneda ARS, zona America/Argentina/Buenos_Aires. */
export const TZ = "America/Argentina/Buenos_Aires";

export function fmtDate(d?: Date | string | null): string {
  if (!d) return "—";
  const date = typeof d === "string" ? (d.length === 10 ? new Date(d + "T12:00:00-03:00") : new Date(d)) : d;
  return new Intl.DateTimeFormat("es-AR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}
export function fmtDateTime(d?: Date | string | null): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("es-AR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}
export function fmtMoney(v?: string | number | null, currency = "ARS"): string {
  if (v === null || v === undefined || v === "") return "—";
  return new Intl.NumberFormat("es-AR", { style: "currency", currency }).format(Number(v));
}
export function fmtNumber(v?: string | number | null, digits = 0): string {
  if (v === null || v === undefined || v === "") return "—";
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: digits || 4, minimumFractionDigits: digits }).format(Number(v));
}
/** Días corridos transcurridos desde una fecha. */
export function daysSince(d?: Date | string | null): number {
  if (!d) return 0;
  const date = typeof d === "string" ? new Date(d) : d;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
}
/** Fecha de hoy (AAAA-MM-DD) en zona horaria de Buenos Aires. */
export function todayAR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}
export function fullName(u?: { firstName: string; lastName: string } | null): string {
  return u ? `${u.firstName} ${u.lastName}` : "—";
}
