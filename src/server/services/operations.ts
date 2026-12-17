/** Logística, recepción de mercadería, facturación, refacturación y Calidad. */
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db";
import {
  tickets, ticketItems, logisticsOperations, goodsReceipts, goodsReceiptItems, warehouses, creditNotes, ticketCreditNotes,
  companies, qualityCases, correctiveActions, tasks,
} from "../db/schema";
import { BusinessError, ForbiddenError } from "./errors";
import { audit, diff, history } from "./audit";
import { authorizeTask, billingBlockers, completeTask, currentOpenTask, lockTicket } from "../workflow/engine";
import { notify, observerIds } from "../notifications/notify";
import { can, type CurrentUser } from "../auth/permissions";

const optStr = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().optional());
const optDate = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());

/* ───────────── Logística ───────────── */
export const logisticsSchema = z.object({
  needsPickup: z.boolean(),
  address: optStr, contactName: optStr, contactPhone: optStr, scheduledDate: optDate, carrier: optStr,
  status: z.enum(["PENDIENTE_COORDINACION", "RETIRO_COORDINADO", "PENDIENTE_RETIRO", "RETIRO_REALIZADO", "EN_TRANSITO", "INCIDENCIA"]),
  pickedUpAt: optDate, incidents: optStr, observations: optStr,
  pickedQty: z.record(z.string(), z.coerce.number().min(0)).optional(),
});
const LOG_TO_OPERATIONAL: Record<string, string> = {
  PENDIENTE_COORDINACION: "PENDIENTE_COORDINACION_LOGISTICA", RETIRO_COORDINADO: "PENDIENTE_RETIRO", PENDIENTE_RETIRO: "PENDIENTE_RETIRO",
  RETIRO_REALIZADO: "MERCADERIA_EN_TRANSITO", EN_TRANSITO: "MERCADERIA_EN_TRANSITO", INCIDENCIA: "EN_REVISION",
};

export async function updateLogistics(tx: Tx, user: CurrentUser, ticketId: string, raw: unknown) {
  if (!can(user, "logistics.manage")) throw new ForbiddenError();
  const data = logisticsSchema.parse(raw);
  const t = await lockTicket(tx, ticketId);
  const task = await currentOpenTask(tx, ticketId);
  if (!task || task.stageType !== "LOGISTICA") throw new BusinessError("La solicitud no está en una etapa logística.");
  await authorizeTask(tx, user, task);
  if (data.needsPickup && ["RETIRO_COORDINADO", "PENDIENTE_RETIRO"].includes(data.status) && (!data.address || !data.scheduledDate))
    throw new BusinessError("Para coordinar el retiro indique dirección y fecha programada.");
  let [op] = await tx.select().from(logisticsOperations).where(eq(logisticsOperations.ticketId, ticketId));
  if (!op) [op] = await tx.insert(logisticsOperations).values({ ticketId, responsibleId: user.id, needsPickup: data.needsPickup }).returning();
  const next = { ...data, pickedQty: undefined, responsibleId: user.id, updatedAt: new Date() };
  const d = diff(op as unknown as Record<string, unknown>, next, ["needsPickup", "address", "contactName", "contactPhone", "scheduledDate", "carrier", "status", "pickedUpAt", "incidents", "observations"]);
  await tx.update(logisticsOperations).set({
    needsPickup: data.needsPickup, address: data.address ?? null, contactName: data.contactName ?? null, contactPhone: data.contactPhone ?? null,
    scheduledDate: data.scheduledDate ?? null, carrier: data.carrier ?? null, status: data.status, pickedUpAt: data.pickedUpAt ?? null,
    incidents: data.incidents ?? null, observations: data.observations ?? null, responsibleId: user.id, updatedAt: new Date(),
  }).where(eq(logisticsOperations.id, op.id));
  if (data.pickedQty) for (const [itemId, q] of Object.entries(data.pickedQty))
    await tx.update(ticketItems).set({ qtyPickedUp: String(q) }).where(and(eq(ticketItems.id, itemId), eq(ticketItems.ticketId, ticketId)));
  await tx.update(tickets).set({ operationalStatus: LOG_TO_OPERATIONAL[data.status], updatedAt: new Date() }).where(eq(tickets.id, ticketId));
  if (d.changed.length) await history(tx, { ticketId, userId: user.id, action: "LOGISTICA", description: `Actualización logística: ${d.changed.join(", ")}`, data: d });
  if (data.scheduledDate && data.scheduledDate !== op.scheduledDate)
    await notify(tx, { event: "RETIRO_PROGRAMADO", userIds: [t.requesterId, t.salespersonId, ...(await observerIds(tx, ticketId))], ticket: t, actorId: user.id });
}

/** Completa la etapa logística (requiere retiro realizado/en tránsito, o que no haya retiro). */
export async function completeLogistics(tx: Tx, user: CurrentUser, ticketId: string, comment?: string) {
  const task = await currentOpenTask(tx, ticketId);
  if (!task || task.stageType !== "LOGISTICA") throw new BusinessError("La solicitud no está en una etapa logística.");
  const [op] = await tx.select().from(logisticsOperations).where(eq(logisticsOperations.ticketId, ticketId));
  if (op?.needsPickup && !["RETIRO_REALIZADO", "EN_TRANSITO"].includes(op.status))
    throw new BusinessError("Para completar la etapa, el retiro debe figurar como realizado o en tránsito.");
  await completeTask(tx, user, { ticketId, taskId: task.id, outcome: "COMPLETADA", comment });
}

/* ───────────── Recepción de mercadería ───────────── */
export const receptionSchema = z.object({
  hasStockMovement: z.boolean(),
  warehouseCode: optStr,
  notes: optStr,
  items: z.array(z.object({ ticketItemId: z.string().uuid(), qtyReceived: z.coerce.number().min(0, "Cantidad inválida"), notes: optStr })).default([]),
});

export async function confirmReception(tx: Tx, user: CurrentUser, ticketId: string, raw: unknown) {
  if (!can(user, "reception.manage")) throw new ForbiddenError();
  const data = receptionSchema.parse(raw);
  const t = await lockTicket(tx, ticketId);
  const task = await currentOpenTask(tx, ticketId);
  if (!task || task.stageType !== "RECEPCION" || task.status !== "ABIERTA") throw new BusinessError("La solicitud no está pendiente de recepción.");
  await authorizeTask(tx, user, task);
  let warehouseId: string | null = null;
  if (data.hasStockMovement) {
    if (!data.warehouseCode) throw new BusinessError("Confirme el almacén de ingreso.");
    const [w] = await tx.select().from(warehouses).where(eq(warehouses.code, data.warehouseCode));
    if (!w) throw new BusinessError("Almacén inexistente.");
    warehouseId = w.id;
  }
  const items = await tx.select().from(ticketItems).where(eq(ticketItems.ticketId, ticketId));
  let isPartial = false;
  if (data.hasStockMovement) {
    if (items.length && !data.items.length) throw new BusinessError("Informe las cantidades efectivamente recibidas por artículo.");
    for (const it of items) {
      const rec = data.items.find((x) => x.ticketItemId === it.id);
      const expected = Number(it.qtyToReturn ?? it.qtyClaimed);
      const got = rec?.qtyReceived ?? 0;
      if (got > expected) throw new BusinessError(`Artículo ${it.productCode}: la cantidad recibida supera la esperada (${expected}). Registre la diferencia como incidencia.`);
      if (got < expected) isPartial = true;
    }
  }
  const [receipt] = await tx.insert(goodsReceipts).values({ ticketId, warehouseId, hasStockMovement: data.hasStockMovement, isPartial, receivedBy: user.id, notes: data.notes ?? null }).returning();
  for (const r of data.items) {
    if (!items.find((i) => i.id === r.ticketItemId)) throw new BusinessError("Artículo no perteneciente a la solicitud.");
    await tx.insert(goodsReceiptItems).values({ receiptId: receipt.id, ticketItemId: r.ticketItemId, qtyReceived: String(r.qtyReceived), warehouseCode: data.warehouseCode ?? null, notes: r.notes ?? null });
    await tx.update(ticketItems).set({ qtyReceived: String(r.qtyReceived), warehouseCode: data.warehouseCode ?? null }).where(eq(ticketItems.id, r.ticketItemId));
  }
  await tx.update(logisticsOperations).set({ status: isPartial ? "RECIBIDO_PARCIAL" : "RECIBIDO_TOTAL", receivedAt: new Date().toISOString().slice(0, 10), updatedAt: new Date() }).where(eq(logisticsOperations.ticketId, ticketId));
  await tx.update(tickets).set({ operationalStatus: "MERCADERIA_RECIBIDA" }).where(eq(tickets.id, ticketId));
  await history(tx, { ticketId, userId: user.id, action: "RECEPCION", description: data.hasStockMovement
    ? `Recepción ${isPartial ? "PARCIAL" : "total"} en almacén ${data.warehouseCode}` : "Se confirmó que no existe movimiento físico de mercadería", data: { receiptId: receipt.id, isPartial } });
  await notify(tx, { event: "MERCADERIA_RECIBIDA", userIds: [t.requesterId, t.salespersonId, ...(await observerIds(tx, ticketId))], ticket: t, actorId: user.id });
  await completeTask(tx, user, { ticketId, taskId: task.id, outcome: isPartial ? "RECEPCION_PARCIAL" : "RECEPCION_TOTAL", comment: data.notes });
  return { isPartial };
}

/* ───────────── Facturación ───────────── */
export const creditNoteSchema = z.object({
  companyId: z.string().uuid(),
  docType: z.string().default("NC"),
  letter: z.string().regex(/^[ABCEM]$/, "Letra inválida"),
  pointOfSale: z.coerce.number().int().min(1).max(99999),
  number: z.coerce.number().int().min(1).max(99999999),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  amount: z.coerce.number().positive("El importe debe ser mayor a cero"),
  currency: z.string().default("ARS"),
  referenceDocument: optStr,
  sapDocEntry: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().optional()),
  pdfAttachmentId: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().uuid().optional()),
  notes: optStr,
  isFinal: z.boolean().default(true),
});

export async function registerCreditNote(tx: Tx, user: CurrentUser, ticketId: string, raw: unknown) {
  if (!can(user, "billing.manage")) throw new ForbiddenError();
  const data = creditNoteSchema.parse(raw);
  const t = await lockTicket(tx, ticketId);
  const task = await currentOpenTask(tx, ticketId);
  if (!task || task.stageType !== "FACTURACION" || task.status !== "ABIERTA") throw new BusinessError("La solicitud no está habilitada para emitir la NC.");
  await authorizeTask(tx, user, task);
  const blockers = await billingBlockers(tx, t);
  if (blockers.length) throw new BusinessError(`No se puede registrar la NC: ${blockers.map((b) => b.message).join(" ")}`, "BLOCKED", blockers);
  const [company] = await tx.select().from(companies).where(eq(companies.id, data.companyId));
  if (!company) throw new BusinessError("Sociedad inexistente.");
  const [existing] = await tx.select({ id: creditNotes.id }).from(creditNotes).where(and(eq(creditNotes.companyId, data.companyId), eq(creditNotes.docType, data.docType),
    eq(creditNotes.letter, data.letter), eq(creditNotes.pointOfSale, data.pointOfSale), eq(creditNotes.number, data.number)));
  if (existing) throw new BusinessError("Ya existe una nota de crédito registrada con esa sociedad, tipo, letra, punto de venta y número.");
  const [nc] = await tx.insert(creditNotes).values({
    companyId: data.companyId, docType: data.docType, letter: data.letter, pointOfSale: data.pointOfSale, number: data.number, issueDate: data.issueDate,
    amount: String(data.amount), currency: data.currency, referenceDocument: data.referenceDocument ?? null, sapDocEntry: data.sapDocEntry ?? null,
    pdfAttachmentId: data.pdfAttachmentId ?? null, notes: data.notes ?? null, createdBy: user.id,
  }).returning();
  await tx.insert(ticketCreditNotes).values({ ticketId, creditNoteId: nc.id });
  const label = `${data.docType} ${data.letter} ${String(data.pointOfSale).padStart(4, "0")}-${String(data.number).padStart(8, "0")} (${company.code})`;
  await history(tx, { ticketId, userId: user.id, action: "NC_REGISTRADA", description: `Se registró la ${label} por ${data.currency} ${data.amount}`, data: { creditNoteId: nc.id } });
  await audit(tx, { userId: user.id, action: "CREDIT_NOTE_CREATE", entity: "credit_notes", entityId: nc.id, newValue: data });
  await tx.update(tickets).set({ operationalStatus: "NC_EMITIDA" }).where(eq(tickets.id, ticketId));
  await notify(tx, { event: "NC_EMITIDA", userIds: [t.requesterId, t.salespersonId, ...(await observerIds(tx, ticketId))], ticket: t, actorId: user.id, vars: { comment: label } });
  if (data.isFinal) await completeTask(tx, user, { ticketId, taskId: task.id, outcome: "NC_EMITIDA" });
  return nc;
}

export async function registerRebilling(tx: Tx, user: CurrentUser, ticketId: string, p: { document: string; date: string }) {
  if (!can(user, "billing.manage")) throw new ForbiddenError();
  if (!p.document?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(p.date ?? "")) throw new BusinessError("Indique el comprobante de refacturación y su fecha.");
  const task = await currentOpenTask(tx, ticketId);
  if (!task || task.stageType !== "REFACTURACION") throw new BusinessError("La solicitud no está pendiente de refacturación.");
  await tx.update(tickets).set({ rebillDocument: p.document.trim(), rebillDate: p.date }).where(eq(tickets.id, ticketId));
  await history(tx, { ticketId, userId: user.id, action: "REFACTURACION", description: `Refacturación registrada: ${p.document} (${p.date})` });
  await completeTask(tx, user, { ticketId, taskId: task.id, outcome: "COMPLETADA" });
}

/* ───────────── Calidad ───────────── */
export const qualitySchema = z.object({
  defectType: optStr, analysisDepartment: optStr, rootCause: optStr, investigationResult: optStr, batch: optStr,
  responsibleId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  status: z.enum(["ABIERTO", "EN_ANALISIS", "ACCIONES_EN_CURSO", "VERIFICACION", "CERRADO"]),
  effectivenessVerified: z.boolean().optional(), effectivenessNotes: optStr,
});

export async function updateQualityCase(tx: Tx, user: CurrentUser, id: string, raw: unknown) {
  if (!can(user, "quality.manage")) throw new ForbiddenError();
  const data = qualitySchema.parse(raw);
  const [qc] = await tx.select().from(qualityCases).where(eq(qualityCases.id, id)).for("update");
  if (!qc) throw new BusinessError("Caso inexistente.");
  if (qc.status === "CERRADO") throw new BusinessError("El caso está cerrado.");
  if (data.status === "CERRADO") {
    if (!data.rootCause) throw new BusinessError("Para cerrar el caso registre la causa raíz.");
    if (data.effectivenessVerified === undefined) throw new BusinessError("Para cerrar el caso registre la verificación de efectividad.");
    const open = await tx.select().from(correctiveActions).where(and(eq(correctiveActions.qualityCaseId, id), inArray(correctiveActions.status, ["PENDIENTE", "EN_CURSO"])));
    if (open.length) throw new BusinessError("Hay acciones correctivas/preventivas abiertas.");
  }
  const d = diff(qc as unknown as Record<string, unknown>, data, Object.keys(data));
  await tx.update(qualityCases).set({ ...data, closedAt: data.status === "CERRADO" ? new Date() : null }).where(eq(qualityCases.id, id));
  await audit(tx, { userId: user.id, action: "QUALITY_UPDATE", entity: "quality_cases", entityId: id, oldValue: d.before, newValue: d.after });
  await history(tx, { ticketId: qc.ticketId, userId: user.id, action: "CALIDAD", description: `Caso de Calidad ${qc.number} actualizado (${d.changed.join(", ") || "sin cambios"})` });
}

export const actionSchema = z.object({
  type: z.enum(["CORRECTIVA", "PREVENTIVA"]), description: z.string().trim().min(5), department: optStr,
  responsibleId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()), dueDate: optDate,
});
export async function addCorrectiveAction(tx: Tx, user: CurrentUser, qualityCaseId: string, raw: unknown) {
  if (!can(user, "quality.manage")) throw new ForbiddenError();
  const data = actionSchema.parse(raw);
  const [a] = await tx.insert(correctiveActions).values({ qualityCaseId, ...data }).returning();
  await audit(tx, { userId: user.id, action: "CORRECTIVE_ACTION_CREATE", entity: "corrective_actions", entityId: a.id, newValue: data });
  if (data.responsibleId) {
    const [qc] = await tx.select().from(qualityCases).where(eq(qualityCases.id, qualityCaseId));
    const [t] = await tx.select().from(tickets).where(eq(tickets.id, qc.ticketId));
    await notify(tx, { event: "TAREA_ASIGNADA", userIds: [data.responsibleId], ticket: t, actorId: user.id, vars: { stage: `Acción ${data.type.toLowerCase()} (${qc.number})` } });
  }
}
export async function setActionStatus(tx: Tx, user: CurrentUser, actionId: string, status: string) {
  if (!can(user, "quality.manage")) throw new ForbiddenError();
  if (!["PENDIENTE", "EN_CURSO", "CUMPLIDA"].includes(status)) throw new BusinessError("Estado inválido.");
  await tx.update(correctiveActions).set({ status, closedAt: status === "CUMPLIDA" ? new Date() : null }).where(eq(correctiveActions.id, actionId));
  await audit(tx, { userId: user.id, action: "CORRECTIVE_ACTION_STATUS", entity: "corrective_actions", entityId: actionId, newValue: { status } });
}

export { tasks };
