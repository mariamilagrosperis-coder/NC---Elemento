import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { ticketAttachments } from "@/server/db/schema";
import { getCurrentUser } from "@/server/auth/session";
import { assertCanViewTicket } from "@/server/auth/permissions";
import { storage } from "@/server/storage";

/** Descarga de adjuntos con control de acceso (los archivos nunca son públicos). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getCurrentUser();
  if (!u) return new Response("No autenticado", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("No encontrado", { status: 404 });
  const [a] = await db.select().from(ticketAttachments).where(eq(ticketAttachments.id, id));
  if (!a) return new Response("No encontrado", { status: 404 });
  try { await assertCanViewTicket(u, a.ticketId); } catch { return new Response("Sin permisos", { status: 403 }); }
  const data = await storage().get(a.storageKey);
  const inline = /^(image\/|application\/pdf)/.test(a.mimeType);
  return new Response(new Uint8Array(data), { headers: {
    "content-type": a.mimeType, "content-length": String(data.length), "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.fileName)}`,
  } });
}
