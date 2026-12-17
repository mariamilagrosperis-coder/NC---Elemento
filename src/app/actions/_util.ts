import "server-only";
import { db, type Tx } from "@/server/db";
import { requireUser } from "@/server/auth/session";
import type { CurrentUser } from "@/server/auth/permissions";
import { BusinessError, friendlyError } from "@/server/services/errors";
import { ZodError } from "zod";

export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string; warnings?: string[] } | { ok: false; error: string; fieldErrors?: Record<string, string>; warnings?: string[] };

/** Ejecuta una acción de servidor: sesión obligatoria, transacción, errores amigables. */
export async function run<T>(fn: (tx: Tx, user: CurrentUser) => Promise<T>, perms: string[] = []): Promise<ActionResult<T>> {
  const user = await requireUser(...perms);
  try {
    const data = await db.transaction((tx) => fn(tx, user));
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ZodError) return { ok: false, error: "Datos inválidos: " + e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
    if (e instanceof BusinessError && e.code === "VALIDATION") {
      const d = e.details as { errors?: Record<string, string>; warnings?: string[] } | undefined;
      return { ok: false, error: e.message, fieldErrors: d?.errors, warnings: d?.warnings };
    }
    return { ok: false, error: friendlyError(e) };
  }
}
