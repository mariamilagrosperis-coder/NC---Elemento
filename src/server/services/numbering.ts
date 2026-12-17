import { sql } from "drizzle-orm";
import type { Tx } from "../db";

/** Numerador atómico por prefijo y año: NC-2026-000001, CAL-2026-0001. */
export async function nextNumber(tx: Tx, prefix: string, year: number, pad = 6) {
  const key = `${prefix}-${year}`;
  const res = await tx.execute(sql`insert into counters (key, value) values (${key}, 1)
    on conflict (key) do update set value = counters.value + 1 returning value`);
  const value = Number((res.rows[0] as { value: number }).value);
  return `${prefix}-${year}-${String(value).padStart(pad, "0")}`;
}
