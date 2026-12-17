"use server";
import { revalidatePath } from "next/cache";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import * as s from "@/server/db/schema";
import { run } from "./_util";
import { createTicket, updateDraft, cancelTicket, addComment, addObserver, respondWithChanges } from "@/server/services/tickets";
import { completeTask, requestInformation, reassignTask, currentOpenTask } from "@/server/workflow/engine";
import { requireUser } from "@/server/auth/session";
import { assertCanViewTicket, type CurrentUser } from "@/server/auth/permissions";
import { checkUpload, newKey, storage } from "@/server/storage";
import { history } from "@/server/services/audit";
import { BusinessError } from "@/server/services/errors";
import type { Outcome } from "@/server/workflow/types";

async function saveFiles(tx: Tx, user: CurrentUser, ticketId: string, files: File[], category: string, context: string) {
  const ids: string[] = [];
  for (const f of files.filter((x) => x && x.size > 0)) {
    checkUpload(f.name, f.type, f.size);
    const key = newKey(ticketId, f.name);
    await storage().put(key, Buffer.from(await f.arrayBuffer()), f.type || "application/octet-stream");
    const [a] = await tx.insert(s.ticketAttachments).values({ ticketId, fileName: f.name.slice(0, 200), mimeType: f.type || "application/octet-stream", sizeBytes: f.size, storageKey: key, category, context, uploadedBy: user.id }).returning();
    ids.push(a.id);
    await history(tx, { ticketId, userId: user.id, action: "ADJUNTO", description: `Adjuntó «${f.name}»` });
  }
  return ids;
}

export async function saveTicketAction(fd: FormData) {
  const payload = JSON.parse(String(fd.get("payload")));
  const submit = fd.get("submit") === "1";
  const ticketId = fd.get("ticketId") ? String(fd.get("ticketId")) : null;
  const files = fd.getAll("files") as File[];
  const categories = fd.getAll("categories").map(String);
  const res = await run(async (tx, user) => {
    let id = ticketId, warnings: string[] = [];
    if (id) warnings = (await updateDraft(tx, user, id, payload, { submit })).warnings;
    else { const r = await createTicket(tx, user, payload, { submit }); id = r.ticket.id; warnings = r.warnings; }
    for (const [i, f] of files.entries()) await saveFiles(tx, user, id!, [f], categories[i] ?? "DOCUMENTACION", "SOLICITUD");
    return { id, warnings };
  }, ["ticket.create"]);
  if (res.ok) revalidatePath("/");
  return res;
}

export async function customerDocsAction(customerId: string, companyId?: string) {
  await requireUser("ticket.create");
  const docs = await db.select().from(s.sourceDocuments).where(and(eq(s.sourceDocuments.customerId, customerId), companyId ? eq(s.sourceDocuments.companyId, companyId) : undefined)).orderBy(asc(s.sourceDocuments.issueDate));
  const out = [];
  for (const d of docs) {
    const lines = await db.select({ l: s.sourceDocumentLines, p: s.products }).from(s.sourceDocumentLines).innerJoin(s.products, eq(s.products.id, s.sourceDocumentLines.productId)).where(eq(s.sourceDocumentLines.sourceDocumentId, d.id));
    out.push({ ...d, lines: lines.map((x) => ({ productCode: x.p.code, description: x.p.description, uom: x.p.uom, qty: Number(x.l.quantity), price: Number(x.l.unitPrice), discount: Number(x.l.discountPct), priceList: x.l.priceList })) });
  }
  return out;
}

export async function searchCustomersAction(q: string) {
  await requireUser();
  const like = `%${q}%`;
  return db.select({ id: s.customers.id, code: s.customers.code, name: s.customers.businessName, cuit: s.customers.cuit }).from(s.customers)
    .where(and(eq(s.customers.isActive, true), or(ilike(s.customers.businessName, like), ilike(s.customers.code, like), ilike(s.customers.cuit, like)))).limit(20);
}

export async function taskAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId")); const taskId = String(fd.get("taskId"));
  const action = String(fd.get("action")); const comment = String(fd.get("comment") ?? "").trim() || null;
  const res = await run(async (tx, user) => {
    if (action === "SOLICITAR_INFO") return requestInformation(tx, user, { ticketId, taskId, question: comment ?? "" });
    const map: Record<string, Outcome> = { APROBAR: "APROBADA", RECHAZAR: "RECHAZADA", VALIDAR: "VALIDADA", COMPLETAR: "COMPLETADA" };
    if (!map[action]) throw new BusinessError("Acción no válida.");
    await completeTask(tx, user, { ticketId, taskId, outcome: map[action], comment });
  });
  revalidatePath(`/solicitudes/${ticketId}`);
  return res;
}

export async function respondInfoAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const changes = fd.get("changes") ? JSON.parse(String(fd.get("changes"))) : undefined;
  const res = await run(async (tx, user) => {
    const files = fd.getAll("files") as File[];
    if (files.length) await saveFiles(tx, user, ticketId, files, "DOCUMENTACION", "SOLICITUD");
    await respondWithChanges(tx, user, { requestId: String(fd.get("requestId")), response: String(fd.get("response") ?? ""), changes });
  });
  revalidatePath(`/solicitudes/${ticketId}`);
  return res;
}

export async function cancelAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const res = await run((tx, user) => cancelTicket(tx, user, ticketId, String(fd.get("reason") ?? "")));
  revalidatePath(`/solicitudes/${ticketId}`);
  return res;
}

export async function commentAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const res = await run(async (tx, user) => {
    const files = fd.getAll("files") as File[];
    if (files.some((f) => f.size > 0)) { await assertCanViewTicket(user, ticketId, tx); await saveFiles(tx, user, ticketId, files, String(fd.get("category") ?? "DOCUMENTACION"), "COMENTARIO"); }
    const body = String(fd.get("body") ?? "").trim();
    if (body) await addComment(tx, user, ticketId, body);
  });
  revalidatePath(`/solicitudes/${ticketId}`);
  return res;
}

export async function observerAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const res = await run((tx, user) => addObserver(tx, user, ticketId, String(fd.get("userId"))));
  revalidatePath(`/solicitudes/${ticketId}`);
  return res;
}

export async function reassignAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const res = await run(async (tx, user) => {
    const task = await currentOpenTask(tx, ticketId);
    if (!task) throw new BusinessError("No hay tareas pendientes.");
    await reassignTask(tx, user, { taskId: task.id, toUserId: String(fd.get("userId")), reason: String(fd.get("reason") ?? "") });
  }, ["task.reassign"]);
  revalidatePath(`/solicitudes/${ticketId}`);
  return res;
}

export async function markNotificationsAction(fd: FormData) {
  const u = await requireUser();
  const id = fd.get("id");
  await db.update(s.notifications).set({ readAt: new Date() }).where(and(eq(s.notifications.userId, u.id), id ? eq(s.notifications.id, String(id)) : undefined));
  revalidatePath("/notificaciones");
}
