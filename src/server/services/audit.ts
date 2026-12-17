import { auditLogs, ticketHistory } from "../db/schema";
import type { Tx } from "../db";

export async function audit(tx: Tx, e: {
  userId?: string | null; action: string; entity: string; entityId?: string | null;
  oldValue?: unknown; newValue?: unknown; justification?: string | null; ip?: string | null;
}) {
  await tx.insert(auditLogs).values({
    userId: e.userId ?? null, action: e.action, entity: e.entity, entityId: e.entityId ?? null,
    oldValue: (e.oldValue ?? null) as any, newValue: (e.newValue ?? null) as any,
    justification: e.justification ?? null, ip: e.ip ?? null,
  });
}

export async function history(tx: Tx, h: {
  ticketId: string; userId?: string | null; action: string; description: string;
  fromStage?: string | null; toStage?: string | null; data?: unknown;
}) {
  await tx.insert(ticketHistory).values({
    ticketId: h.ticketId, userId: h.userId ?? null, action: h.action, description: h.description,
    fromStage: h.fromStage ?? null, toStage: h.toStage ?? null, data: (h.data ?? null) as any,
  });
}

/** Diferencias campo a campo entre dos objetos planos (para auditoría). */
export function diff(oldObj: Record<string, unknown>, newObj: Record<string, unknown>, fields: string[]) {
  const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
  for (const f of fields) {
    const a = norm(oldObj[f]), b = norm(newObj[f]);
    if (b !== undefined && a !== b) { before[f] = oldObj[f] ?? null; after[f] = newObj[f] ?? null; }
  }
  return { changed: Object.keys(after), before, after };
}
function norm(v: unknown) {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)) && !/^0\d/.test(v))) return String(Number(v));
  if (v instanceof Date) return v.toISOString();
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}
