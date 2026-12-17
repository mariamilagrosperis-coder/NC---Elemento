"use server";
import { revalidatePath } from "next/cache";
import { run } from "./_util";
import { updateLogistics, completeLogistics, confirmReception, registerCreditNote, registerRebilling, updateQualityCase, addCorrectiveAction, setActionStatus } from "@/server/services/operations";

import { ticketAttachments } from "@/server/db/schema";
import { checkUpload, newKey, storage } from "@/server/storage";
import { history } from "@/server/services/audit";

export async function logisticsAction(ticketId: string, data: unknown, complete: boolean) {
  const r = await run(async (tx, u) => { await updateLogistics(tx, u, ticketId, data); if (complete) await completeLogistics(tx, u, ticketId); }, ["logistics.manage"]);
  revalidatePath(`/solicitudes/${ticketId}`); return r;
}
export async function receptionAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const r = await run(async (tx, u) => {
    for (const f of (fd.getAll("files") as File[]).filter((x) => x.size > 0)) {
      checkUpload(f.name, f.type, f.size); const key = newKey(ticketId, f.name);
      await storage().put(key, Buffer.from(await f.arrayBuffer()), f.type);
      await tx.insert(ticketAttachments).values({ ticketId, fileName: f.name, mimeType: f.type, sizeBytes: f.size, storageKey: key, category: "EVIDENCIA", context: "RECEPCION", uploadedBy: u.id });
      await history(tx, { ticketId, userId: u.id, action: "ADJUNTO", description: `Evidencia de recepción: «${f.name}»` });
    }
    return confirmReception(tx, u, ticketId, JSON.parse(String(fd.get("payload"))));
  }, ["reception.manage"]);
  revalidatePath(`/solicitudes/${ticketId}`); return r;
}
export async function billingAction(fd: FormData) {
  const ticketId = String(fd.get("ticketId"));
  const r = await run(async (tx, u) => {
    const data = JSON.parse(String(fd.get("payload")));
    const pdf = fd.get("pdf") as File | null;
    if (pdf && pdf.size > 0) {
      checkUpload(pdf.name, pdf.type, pdf.size); const key = newKey(ticketId, pdf.name);
      await storage().put(key, Buffer.from(await pdf.arrayBuffer()), pdf.type);
      const [a] = await tx.insert(ticketAttachments).values({ ticketId, fileName: pdf.name, mimeType: pdf.type, sizeBytes: pdf.size, storageKey: key, category: "NC", context: "FACTURACION", uploadedBy: u.id }).returning();
      data.pdfAttachmentId = a.id;
    }
    await registerCreditNote(tx, u, ticketId, data);
  }, ["billing.manage"]);
  revalidatePath(`/solicitudes/${ticketId}`); return r;
}
export async function rebillAction(ticketId: string, document: string, date: string) {
  const r = await run((tx, u) => registerRebilling(tx, u, ticketId, { document, date }), ["billing.manage"]);
  revalidatePath(`/solicitudes/${ticketId}`); return r;
}
export async function qualityAction(id: string, data: unknown) {
  const r = await run((tx, u) => updateQualityCase(tx, u, id, data), ["quality.manage"]);
  revalidatePath(`/calidad/${id}`); return r;
}
export async function correctiveAction(id: string, data: unknown) {
  const r = await run((tx, u) => addCorrectiveAction(tx, u, id, data), ["quality.manage"]);
  revalidatePath(`/calidad/${id}`); return r;
}
export async function correctiveStatusAction(caseId: string, actionId: string, status: string) {
  const r = await run((tx, u) => setActionStatus(tx, u, actionId, status), ["quality.manage"]);
  revalidatePath(`/calidad/${caseId}`); return r;
}
