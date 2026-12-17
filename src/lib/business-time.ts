/**
 * Cálculo de plazos en horas hábiles (lunes a viernes, jornada configurable, feriados excluidos),
 * en hora de Buenos Aires (UTC-03, sin horario de verano vigente).
 */
export type WorkCalendar = { startHour: number; endHour: number; holidays: Set<string> };
const OFFSET_MS = 3 * 3600_000; // UTC-3

function local(d: Date) { return new Date(d.getTime() - OFFSET_MS); } // «reloj» local expresado en UTC
function fromLocal(d: Date) { return new Date(d.getTime() + OFFSET_MS); }
function ymd(l: Date) { return l.toISOString().slice(0, 10); }
export function isBusinessDay(l: Date, cal: WorkCalendar) {
  const dow = l.getUTCDay();
  return dow !== 0 && dow !== 6 && !cal.holidays.has(ymd(l));
}

/** Suma horas hábiles a una fecha. */
export function addBusinessHours(start: Date, hours: number, cal: WorkCalendar): Date {
  let l = local(start);
  let remaining = hours * 3600_000;
  for (let guard = 0; guard < 3650; guard++) {
    const dayStart = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate(), cal.startHour));
    const dayEnd = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate(), cal.endHour));
    if (!isBusinessDay(l, cal) || l >= dayEnd) { l = new Date(dayStart.getTime() + 86_400_000); continue; }
    if (l < dayStart) l = dayStart;
    const available = dayEnd.getTime() - l.getTime();
    if (remaining <= available) return fromLocal(new Date(l.getTime() + remaining));
    remaining -= available;
    l = new Date(dayStart.getTime() + 86_400_000);
  }
  return fromLocal(l);
}

/** Horas hábiles transcurridas entre dos fechas. */
export function businessHoursBetween(a: Date, b: Date, cal: WorkCalendar): number {
  if (b <= a) return 0;
  let l = local(a); const end = local(b); let ms = 0;
  for (let guard = 0; guard < 3650 && l < end; guard++) {
    const dayStart = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate(), cal.startHour));
    const dayEnd = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate(), cal.endHour));
    if (isBusinessDay(l, cal)) {
      const s = Math.max(l.getTime(), dayStart.getTime());
      const e = Math.min(end.getTime(), dayEnd.getTime());
      if (e > s) ms += e - s;
    }
    l = new Date(dayStart.getTime() + 86_400_000 - cal.startHour * 3600_000); // medianoche siguiente
  }
  return ms / 3600_000;
}

export type Semaphore = "VERDE" | "AMARILLO" | "ROJO" | "GRIS";
export function semaphore(opts: { startedAt?: Date | null; dueAt?: Date | null; closed?: boolean; warnPercent?: number; now?: Date }): Semaphore {
  if (opts.closed) return "GRIS";
  if (!opts.dueAt || !opts.startedAt) return "VERDE";
  const now = opts.now ?? new Date();
  if (now > opts.dueAt) return "ROJO";
  const total = opts.dueAt.getTime() - opts.startedAt.getTime();
  const used = now.getTime() - opts.startedAt.getTime();
  return total > 0 && used / total >= (opts.warnPercent ?? 75) / 100 ? "AMARILLO" : "VERDE";
}
