import { eq } from "drizzle-orm";
import type { Tx } from "../db";
import { holidays, slaConfigurations, appSettings } from "../db/schema";
import { addBusinessHours, type WorkCalendar } from "@/lib/business-time";

export async function getSetting<T>(tx: Tx, key: string, fallback: T): Promise<T> {
  const [r] = await tx.select().from(appSettings).where(eq(appSettings.key, key));
  return (r?.value as T) ?? fallback;
}

export async function loadCalendar(tx: Tx): Promise<WorkCalendar> {
  const hours = await getSetting(tx, "calendar.workHours", { startHour: 9, endHour: 18 });
  const h = await tx.select({ date: holidays.date }).from(holidays);
  return { startHour: hours.startHour, endHour: hours.endHour, holidays: new Set(h.map((x) => x.date)) };
}

type SlaQuery = { reasonId?: string | null; stageKey?: string | null; stageType?: string | null; priority?: string | null; departmentId?: string | null };

/** Selecciona la configuración de SLA más específica que aplica. */
export async function resolveSla(tx: Tx, q: SlaQuery, fallbackHours?: number | null) {
  const all = await tx.select().from(slaConfigurations).where(eq(slaConfigurations.isActive, true));
  let best: (typeof all)[number] | null = null, bestScore = -1;
  for (const c of all) {
    const pairs: [unknown, unknown, number][] = [
      [c.reasonId, q.reasonId, 8], [c.stageKey, q.stageKey, 4], [c.stageType, q.stageType, 2], [c.priority, q.priority, 1], [c.departmentId, q.departmentId, 1],
    ];
    if (c.stageType === "TOTAL" && q.stageType !== "TOTAL") continue;
    if (q.stageType === "TOTAL" && c.stageType !== "TOTAL") continue;
    let score = 0, ok = true;
    for (const [cv, qv, w] of pairs) { if (cv == null) continue; if (cv !== qv) { ok = false; break; } score += w; }
    if (ok && score > bestScore) { best = c; bestScore = score; }
  }
  if (best) return { hours: best.businessHours, warnPercent: best.warnPercent, escalate: best.escalate };
  const def = await getSetting(tx, "sla.defaultStageHours", 16);
  return { hours: fallbackHours ?? def, warnPercent: 75, escalate: true };
}

export async function computeDue(tx: Tx, start: Date, q: SlaQuery, fallbackHours?: number | null) {
  const sla = await resolveSla(tx, q, fallbackHours);
  const cal = await loadCalendar(tx);
  return { dueAt: addBusinessHours(start, sla.hours, cal), ...sla };
}
