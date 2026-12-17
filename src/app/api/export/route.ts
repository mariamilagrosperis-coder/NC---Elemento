import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/auth/permissions";
import { exportRows, EXPORT_COLUMNS, type TicketFilters } from "@/server/services/queries";
import { toCsv, toXlsx } from "@/server/services/tabular";
import { audit } from "@/server/services/audit";
import { db } from "@/server/db";

/** Exportación respetando permisos: solo se exportan las solicitudes visibles para el usuario. */
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u) return new Response("No autenticado", { status: 401 });
  if (!can(u, "reports.export")) return new Response("Sin permisos", { status: 403 });
  const p = Object.fromEntries(new URL(req.url).searchParams) as TicketFilters & { format?: string };
  const rows = await exportRows(u, p);
  await audit(db, { userId: u.id, action: "EXPORT", entity: "tickets", newValue: { filters: p, rows: rows.length } });
  const stamp = new Date().toISOString().slice(0, 10);
  if (p.format === "csv") return new Response(toCsv(EXPORT_COLUMNS, rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="notas-credito-${stamp}.csv"` } });
  const buf = await toXlsx("Solicitudes", EXPORT_COLUMNS, rows);
  return new Response(new Uint8Array(buf), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="notas-credito-${stamp}.xlsx"` } });
}
