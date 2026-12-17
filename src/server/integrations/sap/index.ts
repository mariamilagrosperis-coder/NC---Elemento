import { eq } from "drizzle-orm";
import { db } from "../../db";
import { integrationJobs, integrationLogs } from "../../db/schema";
import { MockSapProvider } from "./mock";
import { ServiceLayerProvider } from "./service-layer";
import type { ErpProvider } from "./types";

let p: ErpProvider | null = null;
export function erp(): ErpProvider {
  p ??= process.env.SAP_PROVIDER === "servicelayer" ? new ServiceLayerProvider() : new MockSapProvider();
  return p;
}

/** Ejecuta una operación de integración registrando trabajo, logs e idempotencia. */
export async function runIntegrationJob<T>(op: { operation: string; companyCode?: string; idempotencyKey: string; payload?: unknown; ticketId?: string }, fn: () => Promise<T>) {
  const [existing] = await db.select().from(integrationJobs).where(eq(integrationJobs.idempotencyKey, op.idempotencyKey));
  if (existing?.status === "OK") return existing.result as T; // idempotencia: no repetir operaciones exitosas
  const [job] = existing ? [existing] : await db.insert(integrationJobs).values({ provider: "SAP_B1", operation: op.operation, companyCode: op.companyCode, idempotencyKey: op.idempotencyKey, payload: (op.payload ?? null) as any, ticketId: op.ticketId }).returning();
  try {
    const result = await fn();
    await db.update(integrationJobs).set({ status: "OK", result: result as any, attempts: job.attempts + 1, finishedAt: new Date(), error: null }).where(eq(integrationJobs.id, job.id));
    await db.insert(integrationLogs).values({ jobId: job.id, level: "INFO", message: `${op.operation} OK (${erp().name})` });
    return result;
  } catch (e) {
    await db.update(integrationJobs).set({ status: "ERROR", attempts: job.attempts + 1, error: (e as Error).message, finishedAt: new Date() }).where(eq(integrationJobs.id, job.id));
    await db.insert(integrationLogs).values({ jobId: job.id, level: "ERROR", message: (e as Error).message });
    throw e;
  }
}
export type { ErpProvider };
