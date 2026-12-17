import { z } from "zod";
import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Tx } from "../db";
import {
  tickets, ticketItems, creditNoteReasons, customers, customerAssignments, products, sourceDocuments, companies,
  workflowVersions, ticketObservers, ticketComments, users, tasks, informationRequests, workflowInstances, ticketCreditNotes, creditNotes,
} from "../db/schema";
import { BusinessError, ForbiddenError } from "./errors";
import { audit, diff, history } from "./audit";
import { nextNumber } from "./numbering";
import { startWorkflow, respondInformation, lockTicket } from "../workflow/engine";
import { notify, observerIds } from "../notifications/notify";
import { assertCanViewTicket, can, type CurrentUser } from "../auth/permissions";
import { parseDocNumber } from "@/lib/documents";
import { WITHDRAWAL_MISMATCH_MSG } from "@/lib/constants";

const optNum = z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : Number(String(v).replace(",", "."))), z.number().finite().optional());
const optStr = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().trim().optional());

export const itemSchema = z.object({
  productCode: z.string().trim().min(1, "Código de artículo obligatorio"),
  description: optStr, uom: optStr,
  qtyInvoiced: optNum, qtyClaimed: optNum, qtyToReturn: optNum,
  unitPriceOriginal: optNum, unitPriceCorrect: optNum, priceList: optStr, commercialPriority: optStr,
  discountOriginal: optNum, discountCorrect: optNum, estimatedAmount: optNum, commercialAgreement: optStr,
  batch: optStr, warehouseCode: optStr, notes: optStr,
});
export const ticketInputSchema = z.object({
  origin: z.enum(["RECLAMO_CLIENTE", "DETECCION_INTERNA", "NECESIDAD_COMERCIAL_ADMIN"]),
  customerId: z.string().uuid("Seleccione un cliente"),
  companyId: z.string().uuid("Seleccione la sociedad"),
  reasonId: z.string().uuid("Seleccione un motivo"),
  docType: optStr, docLetter: optStr, docRef: optStr, docDate: optStr,
  description: z.string().trim().default(""),
  withdrawal: z.boolean().default(false),
  scope: z.enum(["TOTAL", "PARCIAL"]).default("TOTAL"),
  priority: z.enum(["BAJA", "MEDIA", "ALTA", "URGENTE"]).default("MEDIA"),
  estimatedAmount: optNum,
  currency: z.string().default("ARS"),
  requiresLogistics: z.boolean().default(false),
  items: z.array(itemSchema).default([]),
  confirmDuplicate: z.boolean().default(false),
});
export type TicketInput = z.infer<typeof ticketInputSchema>;

export type ValidationResult = {
  errors: Record<string, string>;
  warnings: string[];
  duplicates: { id: string; number: string; status: string }[];
  resolved: { pointOfSale?: number; number?: number; letter?: string; sourceDocumentId?: string | null; productIds: (string | null)[] };
};

/** Reglas de negocio de la solicitud (se ejecutan SIEMPRE en el servidor). */
export async function validateTicket(tx: Tx, input: TicketInput, excludeTicketId?: string): Promise<ValidationResult> {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  const [reason] = await tx.select().from(creditNoteReasons).where(eq(creditNoteReasons.id, input.reasonId));
  if (!reason) return { errors: { reasonId: "Motivo inexistente" }, warnings, duplicates: [], resolved: { productIds: [] } };
  if (!reason.isEnabled) errors.reasonId = `El motivo «${reason.name}» no está habilitado. ${reason.pendingNote ?? ""}`.trim();

  if (!input.description || input.description.length < 10) errors.description = "La descripción detallada del reclamo es obligatoria (mínimo 10 caracteres).";

  // Compatibilidad motivo ↔ retiro (parametrizable por motivo)
  if ((reason.withdrawalRule === "NO_PERMITIDO" && input.withdrawal) || (reason.withdrawalRule === "REQUERIDO" && !input.withdrawal))
    errors.withdrawal = WITHDRAWAL_MISMATCH_MSG;
  if (reason.withdrawalRule === "EVALUAR" && input.withdrawal) warnings.push("Este motivo requiere evaluar el retiro caso por caso: Logística validará la necesidad.");

  // Comprobante
  const resolved: ValidationResult["resolved"] = { productIds: [] };
  if (input.docRef) {
    const parsed = parseDocNumber(input.docRef);
    if (!parsed) errors.docRef = "Formato de comprobante inválido. Ejemplos válidos: 2-58745 o A-0002-00058745.";
    else {
      resolved.pointOfSale = parsed.pointOfSale; resolved.number = parsed.number; resolved.letter = parsed.letter ?? input.docLetter ?? "A";
      if (!input.docType) errors.docType = "Indique el tipo de comprobante.";
    }
  } else if (reason.requiresDocument) errors.docRef = "Este motivo requiere indicar el comprobante asociado.";

  if (resolved.number && input.docType) {
    const [doc] = await tx.select().from(sourceDocuments).where(and(eq(sourceDocuments.companyId, input.companyId), eq(sourceDocuments.docType, input.docType),
      eq(sourceDocuments.letter, resolved.letter!), eq(sourceDocuments.pointOfSale, resolved.pointOfSale!), eq(sourceDocuments.number, resolved.number)));
    if (doc) {
      resolved.sourceDocumentId = doc.id;
      if (doc.customerId !== input.customerId) errors.docRef = "El comprobante indicado pertenece a otro cliente.";
    } else warnings.push("El comprobante no figura en los comprobantes cargados en el sistema. Verifique sociedad, tipo, letra y número.");
    if (reason.code === "12" && input.docType !== "FCE") errors.docType = "El motivo «Rechazo de FCE» requiere un comprobante de tipo FCE.";
  }

  // Ítems
  if (input.scope === "PARCIAL" && reason.requiresItemsWhenPartial && input.items.length === 0)
    errors.items = "Cuando la NC es parcial por artículos, debe informar los códigos de artículo.";
  const codes = input.items.map((i) => i.productCode.toUpperCase());
  const prods = codes.length ? await tx.select({ id: products.id, code: products.code }).from(products).where(inArray(products.code, codes)) : [];
  input.items.forEach((it, i) => {
    const p = prods.find((x) => x.code === it.productCode.toUpperCase());
    resolved.productIds.push(p?.id ?? null);
    if (!p) warnings.push(`El artículo ${it.productCode} no existe en el maestro de artículos.`);
    const neg = (["qtyInvoiced", "qtyClaimed", "qtyToReturn", "unitPriceOriginal", "unitPriceCorrect", "estimatedAmount"] as const).filter((k) => it[k] !== undefined && it[k]! < 0);
    if (neg.length) errors[`items.${i}`] = `Línea ${i + 1}: no se admiten valores negativos.`;
    else if (it.qtyClaimed === undefined || it.qtyClaimed <= 0) {
      if (reason.itemFields && (reason.itemFields as string[]).includes("qtyClaimed")) errors[`items.${i}`] = `Línea ${i + 1}: la cantidad reclamada debe ser mayor a cero.`;
    } else if (it.qtyInvoiced !== undefined && it.qtyClaimed > it.qtyInvoiced) errors[`items.${i}`] = `Línea ${i + 1}: la cantidad reclamada supera la facturada.`;
    else if (it.qtyToReturn !== undefined && it.qtyToReturn > it.qtyClaimed) errors[`items.${i}`] = `Línea ${i + 1}: la cantidad a devolver supera la reclamada.`;
    for (const k of ["discountOriginal", "discountCorrect"] as const) if (it[k] !== undefined && (it[k]! < 0 || it[k]! > 100)) errors[`items.${i}`] = `Línea ${i + 1}: el descuento debe estar entre 0 y 100.`;
  });
  if (new Set(codes).size !== codes.length) warnings.push("Hay artículos repetidos en el detalle.");

  for (const f of (reason.requiredFields as string[]) ?? []) {
    if (f === "estimatedAmount" && !(input.estimatedAmount! > 0)) errors.estimatedAmount = "Este motivo requiere informar el importe estimado.";
    if (f === "docDate" && !input.docDate) errors.docDate = "Este motivo requiere la fecha del comprobante.";
    if (f === "items" && input.items.length === 0) errors.items = "Este motivo requiere detallar artículos.";
  }
  if (input.estimatedAmount !== undefined && input.estimatedAmount < 0) errors.estimatedAmount = "El importe no puede ser negativo.";

  // Posibles duplicados: mismo cliente + mismo comprobante + mismo motivo, no cancelados
  const duplicates: ValidationResult["duplicates"] = [];
  if (resolved.number) {
    const rows = await tx.select({ id: tickets.id, number: tickets.number, status: tickets.status }).from(tickets).where(and(
      eq(tickets.customerId, input.customerId), eq(tickets.reasonId, input.reasonId), eq(tickets.companyId, input.companyId),
      eq(tickets.docPointOfSale, resolved.pointOfSale!), eq(tickets.docNumber, resolved.number),
      notInArray(tickets.status, ["CANCELADA", "BORRADOR"]), excludeTicketId ? sql`${tickets.id} <> ${excludeTicketId}` : undefined));
    duplicates.push(...rows);
  } else if (input.estimatedAmount) {
    const rows = await tx.select({ id: tickets.id, number: tickets.number, status: tickets.status }).from(tickets).where(and(
      eq(tickets.customerId, input.customerId), eq(tickets.reasonId, input.reasonId), eq(tickets.estimatedAmount, String(input.estimatedAmount)),
      notInArray(tickets.status, ["CANCELADA", "BORRADOR"]), sql`${tickets.createdAt} > now() - interval '30 days'`,
      excludeTicketId ? sql`${tickets.id} <> ${excludeTicketId}` : undefined));
    duplicates.push(...rows);
  }
  if (duplicates.length && !input.confirmDuplicate)
    errors.duplicate = `Posible solicitud duplicada: ${duplicates.map((d) => d.number).join(", ")}. Verifique y confirme si corresponde continuar.`;
  return { errors, warnings, duplicates, resolved };
}

async function customerStaff(tx: Tx, customerId: string) {
  const rows = await tx.select().from(customerAssignments).where(eq(customerAssignments.customerId, customerId));
  return {
    salespersonId: rows.find((r) => r.kind === "VENDEDOR")?.userId ?? null,
    analystId: rows.find((r) => r.kind === "ANALISTA")?.userId ?? null,
    all: rows,
  };
}

function itemValues(ticketId: string, items: TicketInput["items"], productIds: (string | null)[]) {
  const s = (v?: number) => (v === undefined ? null : String(v));
  return items.map((it, i) => ({
    ticketId, productId: productIds[i] ?? null, productCode: it.productCode.toUpperCase(), description: it.description ?? null, uom: it.uom ?? null,
    qtyInvoiced: s(it.qtyInvoiced), qtyClaimed: s(it.qtyClaimed ?? 0)!, qtyToReturn: s(it.qtyToReturn ?? it.qtyClaimed),
    unitPriceOriginal: s(it.unitPriceOriginal), unitPriceCorrect: s(it.unitPriceCorrect), priceList: it.priceList ?? null,
    commercialPriority: it.commercialPriority ?? null, discountOriginal: s(it.discountOriginal), discountCorrect: s(it.discountCorrect),
    estimatedAmount: s(it.estimatedAmount), commercialAgreement: it.commercialAgreement ?? null, batch: it.batch ?? null,
    warehouseCode: it.warehouseCode ?? null, notes: it.notes ?? null,
  }));
}

/** Crea una solicitud como borrador o la envía (inicia el circuito). */
export async function createTicket(tx: Tx, user: CurrentUser, raw: unknown, opts: { submit: boolean }) {
  if (!can(user, "ticket.create")) throw new ForbiddenError();
  const input = ticketInputSchema.parse(raw);
  const v = await validateTicket(tx, input);
  if (opts.submit && Object.keys(v.errors).length) throw new BusinessError("Revise los datos de la solicitud.", "VALIDATION", v);
  const staff = await customerStaff(tx, input.customerId);
  const year = new Date().getFullYear();
  const number = await nextNumber(tx, "NC", year);
  const [t] = await tx.insert(tickets).values({
    number, year, seq: Number(number.slice(-6)), status: "BORRADOR", operationalStatus: "BORRADOR",
    requesterId: user.id, requesterDepartmentId: user.departmentId, origin: input.origin, customerId: input.customerId, companyId: input.companyId,
    salespersonId: staff.salespersonId, analystId: staff.analystId, sourceDocumentId: v.resolved.sourceDocumentId ?? null,
    docType: input.docType ?? null, docLetter: v.resolved.letter ?? input.docLetter ?? null, docPointOfSale: v.resolved.pointOfSale ?? null, docNumber: v.resolved.number ?? null,
    docDate: input.docDate ?? null, reasonId: input.reasonId, description: input.description, withdrawal: input.withdrawal, scope: input.scope,
    priority: input.priority, estimatedAmount: input.estimatedAmount !== undefined ? String(input.estimatedAmount) : null, currency: input.currency,
    requiresLogistics: input.requiresLogistics,
  }).returning();
  if (input.items.length) await tx.insert(ticketItems).values(itemValues(t.id, input.items, v.resolved.productIds));
  await history(tx, { ticketId: t.id, userId: user.id, action: "CREACION", description: opts.submit ? "Solicitud creada y enviada" : "Borrador creado" });
  await audit(tx, { userId: user.id, action: "TICKET_CREATE", entity: "tickets", entityId: t.id, newValue: { number, ...input, items: input.items.length } });
  if (opts.submit) await submit(tx, user, t);
  return { ticket: t, warnings: v.warnings };
}

export async function updateDraft(tx: Tx, user: CurrentUser, ticketId: string, raw: unknown, opts: { submit: boolean }) {
  const t = await lockTicket(tx, ticketId);
  if (t.requesterId !== user.id) throw new ForbiddenError("Solo el solicitante puede editar el borrador.");
  if (t.status !== "BORRADOR") throw new BusinessError("Solo se pueden editar solicitudes en borrador.");
  const input = ticketInputSchema.parse(raw);
  const v = await validateTicket(tx, input, ticketId);
  if (opts.submit && Object.keys(v.errors).length) throw new BusinessError("Revise los datos de la solicitud.", "VALIDATION", v);
  const staff = await customerStaff(tx, input.customerId);
  await tx.update(tickets).set({
    origin: input.origin, customerId: input.customerId, companyId: input.companyId, reasonId: input.reasonId, salespersonId: staff.salespersonId, analystId: staff.analystId,
    sourceDocumentId: v.resolved.sourceDocumentId ?? null, docType: input.docType ?? null, docLetter: v.resolved.letter ?? null, docPointOfSale: v.resolved.pointOfSale ?? null,
    docNumber: v.resolved.number ?? null, docDate: input.docDate ?? null, description: input.description, withdrawal: input.withdrawal, scope: input.scope, priority: input.priority,
    estimatedAmount: input.estimatedAmount !== undefined ? String(input.estimatedAmount) : null, currency: input.currency, requiresLogistics: input.requiresLogistics, updatedAt: new Date(),
  }).where(eq(tickets.id, ticketId));
  await tx.delete(ticketItems).where(eq(ticketItems.ticketId, ticketId));
  if (input.items.length) await tx.insert(ticketItems).values(itemValues(ticketId, input.items, v.resolved.productIds));
  if (opts.submit) {
    const [fresh] = await tx.select().from(tickets).where(eq(tickets.id, ticketId));
    await submit(tx, user, fresh);
  }
  return { warnings: v.warnings };
}

async function submit(tx: Tx, user: CurrentUser, t: typeof tickets.$inferSelect) {
  const [reason] = await tx.select().from(creditNoteReasons).where(eq(creditNoteReasons.id, t.reasonId));
  if (!reason.workflowId) throw new BusinessError("El motivo no tiene un circuito asociado.");
  const [version] = await tx.select().from(workflowVersions).where(and(eq(workflowVersions.workflowId, reason.workflowId), eq(workflowVersions.status, "PUBLICADA")))
    .orderBy(desc(workflowVersions.version)).limit(1);
  if (!version) throw new BusinessError(`El circuito del motivo «${reason.name}» no tiene una versión publicada. No puede iniciarse.`);
  // Observadores automáticos según configuración del motivo
  const staff = await customerStaff(tx, t.customerId);
  const kinds = (reason.autoObserverKinds as string[]) ?? [];
  const obs = staff.all.filter((a) => kinds.includes(a.kind) && a.userId !== user.id).map((a) => a.userId);
  for (const uid of [...new Set(obs)]) await tx.insert(ticketObservers).values({ ticketId: t.id, userId: uid, source: "AUTO" }).onConflictDoNothing();
  await history(tx, { ticketId: t.id, userId: user.id, action: "ENVIO", description: `Solicitud enviada. Circuito: ${reason.name} (versión ${version.version})` });
  const [c] = await tx.select({ n: customers.businessName }).from(customers).where(eq(customers.id, t.customerId));
  await notify(tx, { event: "TICKET_CREADO", userIds: obs, ticket: t, actorId: user.id, vars: { reason: reason.name, customer: c?.n } });
  await startWorkflow(tx, t, version.id, user.id);
}

/** Campos cuya modificación luego de una aprobación obliga a repetirla. */
const RELEVANT_FIELDS = ["estimatedAmount", "scope", "withdrawal", "docType", "docPointOfSale", "docNumber", "companyId", "requiresLogistics"];
const EDITABLE_FIELDS = [...RELEVANT_FIELDS, "description", "priority", "docDate", "docLetter"];

/**
 * El solicitante responde una solicitud de información y, opcionalmente, corrige datos.
 * Toda modificación queda registrada; si es relevante, se invalidan las aprobaciones afectadas.
 */
export async function respondWithChanges(tx: Tx, user: CurrentUser, p: { requestId: string; response: string; changes?: Partial<TicketInput> }) {
  const [ir] = await tx.select().from(informationRequests).where(eq(informationRequests.id, p.requestId));
  if (!ir) throw new BusinessError("Solicitud de información inexistente.");
  const t = await lockTicket(tx, ir.ticketId);
  const relevant: string[] = [];
  if (p.changes && Object.keys(p.changes).length) {
    const c = p.changes;
    const next: Record<string, unknown> = {};
    if (c.description !== undefined) next.description = c.description;
    if (c.priority !== undefined) next.priority = c.priority;
    if (c.estimatedAmount !== undefined) next.estimatedAmount = String(c.estimatedAmount);
    if (c.scope !== undefined) next.scope = c.scope;
    if (c.withdrawal !== undefined) next.withdrawal = c.withdrawal;
    if (c.requiresLogistics !== undefined) next.requiresLogistics = c.requiresLogistics;
    if (c.docDate !== undefined) next.docDate = c.docDate;
    if (c.docRef !== undefined) {
      const parsed = parseDocNumber(c.docRef ?? "");
      if (!parsed) throw new BusinessError("Formato de comprobante inválido.");
      next.docPointOfSale = parsed.pointOfSale; next.docNumber = parsed.number; if (parsed.letter) next.docLetter = parsed.letter;
    }
    if (next.withdrawal !== undefined) {
      const [reason] = await tx.select().from(creditNoteReasons).where(eq(creditNoteReasons.id, t.reasonId));
      if (reason.withdrawalRule === "NO_PERMITIDO" && next.withdrawal) throw new BusinessError(WITHDRAWAL_MISMATCH_MSG);
    }
    const d = diff(t as unknown as Record<string, unknown>, next, EDITABLE_FIELDS);
    if (d.changed.length) {
      await tx.update(tickets).set({ ...(next as object), updatedAt: new Date(), rowVersion: sql`${tickets.rowVersion} + 1` }).where(eq(tickets.id, t.id));
      await history(tx, { ticketId: t.id, userId: user.id, action: "MODIFICACION_DATOS", description: `Se modificaron datos: ${d.changed.join(", ")}`, data: d });
      await audit(tx, { userId: user.id, action: "TICKET_UPDATE", entity: "tickets", entityId: t.id, oldValue: d.before, newValue: d.after, justification: p.response });
      relevant.push(...d.changed.filter((f) => RELEVANT_FIELDS.includes(f)));
    }
    if (c.items) {
      const before = await tx.select().from(ticketItems).where(eq(ticketItems.ticketId, t.id));
      const parsedItems = z.array(itemSchema).parse(c.items);
      const prods = await tx.select({ id: products.id, code: products.code }).from(products).where(inArray(products.code, parsedItems.map((i) => i.productCode.toUpperCase()).concat("-")));
      await tx.delete(ticketItems).where(eq(ticketItems.ticketId, t.id));
      if (parsedItems.length) await tx.insert(ticketItems).values(itemValues(t.id, parsedItems, parsedItems.map((i) => prods.find((p) => p.code === i.productCode.toUpperCase())?.id ?? null)));
      await history(tx, { ticketId: t.id, userId: user.id, action: "MODIFICACION_ARTICULOS", description: `Se modificó el detalle de artículos (${before.length} → ${parsedItems.length} líneas)` });
      await audit(tx, { userId: user.id, action: "TICKET_ITEMS_UPDATE", entity: "ticket_items", entityId: t.id, oldValue: before, newValue: parsedItems });
      relevant.push("items");
    }
  }
  await respondInformation(tx, user, { requestId: p.requestId, response: p.response, relevantChanges: relevant });
}

export async function cancelTicket(tx: Tx, user: CurrentUser, ticketId: string, reason: string) {
  if (!reason?.trim()) throw new BusinessError("Indique el motivo de la cancelación.");
  const t = await lockTicket(tx, ticketId);
  const isOwner = t.requesterId === user.id && can(user, "ticket.cancel");
  if (!isOwner && !can(user, "admin.config")) throw new ForbiddenError("Solo el solicitante puede cancelar la solicitud.");
  if (["COMPLETADA", "CANCELADA"].includes(t.status)) throw new BusinessError("La solicitud ya está finalizada.");
  const ncs = await tx.select().from(ticketCreditNotes).where(eq(ticketCreditNotes.ticketId, ticketId));
  if (ncs.length) throw new BusinessError("No se puede cancelar: ya hay notas de crédito emitidas para esta solicitud.");
  const now = new Date();
  await tx.update(tasks).set({ status: "CANCELADA", completedAt: now }).where(and(eq(tasks.ticketId, ticketId), inArray(tasks.status, ["ABIERTA", "EN_ESPERA"])));
  await tx.update(informationRequests).set({ status: "CANCELADA" }).where(and(eq(informationRequests.ticketId, ticketId), eq(informationRequests.status, "PENDIENTE")));
  await tx.update(workflowInstances).set({ status: "CANCELADA", endedAt: now }).where(eq(workflowInstances.ticketId, ticketId));
  await tx.update(tickets).set({ status: "CANCELADA", operationalStatus: "CANCELADA", cancelReason: reason, currentAssigneeId: null, currentStageName: "Cancelada", stageDueAt: null, closedAt: now, updatedAt: now }).where(eq(tickets.id, ticketId));
  await history(tx, { ticketId, userId: user.id, action: "CANCELACION", description: `Solicitud cancelada: ${reason}` });
  await audit(tx, { userId: user.id, action: "TICKET_CANCEL", entity: "tickets", entityId: ticketId, oldValue: { status: t.status }, newValue: { status: "CANCELADA" }, justification: reason });
  await notify(tx, { event: "CANCELADA", userIds: [t.requesterId, t.currentAssigneeId, ...(await observerIds(tx, ticketId))], ticket: t, actorId: user.id });
}

export async function addComment(tx: Tx, user: CurrentUser, ticketId: string, body: string) {
  if (!body?.trim()) throw new BusinessError("El comentario está vacío.");
  if (!can(user, "ticket.comment")) throw new ForbiddenError();
  await assertCanViewTicket(user, ticketId, tx);
  const [t] = await tx.select().from(tickets).where(eq(tickets.id, ticketId));
  const handles = [...new Set([...body.matchAll(/@([a-z0-9._-]+)/gi)].map((m) => m[1].toLowerCase()))];
  const mentioned = handles.length ? await tx.select({ id: users.id }).from(users).where(inArray(users.username, handles)) : [];
  await tx.insert(ticketComments).values({ ticketId, authorId: user.id, body: body.trim(), mentions: mentioned.map((m) => m.id) as any });
  await history(tx, { ticketId, userId: user.id, action: "COMENTARIO", description: "Agregó un comentario" });
  await notify(tx, { event: "MENCION", userIds: mentioned.map((m) => m.id), ticket: t, actorId: user.id, vars: { actor: `${user.firstName} ${user.lastName}`, comment: body.slice(0, 200) } });
}

export async function addObserver(tx: Tx, user: CurrentUser, ticketId: string, userId: string) {
  const [t] = await tx.select().from(tickets).where(eq(tickets.id, ticketId));
  if (!t) throw new BusinessError("Solicitud inexistente.");
  if (!(can(user, "ticket.observers") || t.requesterId === user.id)) throw new ForbiddenError();
  await assertCanViewTicket(user, ticketId, tx);
  await tx.insert(ticketObservers).values({ ticketId, userId, source: "MANUAL" }).onConflictDoNothing();
  await history(tx, { ticketId, userId: user.id, action: "OBSERVADOR", description: "Se agregó un observador", data: { userId } });
  await notify(tx, { event: "OBSERVADOR", userIds: [userId], ticket: t, actorId: user.id });
}

/** NC previas registradas para el mismo comprobante (para advertir posibles acreditaciones duplicadas). */
export async function priorCreditForDocument(tx: Tx, t: typeof tickets.$inferSelect) {
  if (!t.docNumber) return [];
  return tx.select({ ticket: tickets.number, nc: creditNotes.number, pos: creditNotes.pointOfSale, letter: creditNotes.letter, amount: creditNotes.amount })
    .from(tickets).innerJoin(ticketCreditNotes, eq(ticketCreditNotes.ticketId, tickets.id)).innerJoin(creditNotes, eq(creditNotes.id, ticketCreditNotes.creditNoteId))
    .where(and(eq(tickets.companyId, t.companyId), eq(tickets.docPointOfSale, t.docPointOfSale!), eq(tickets.docNumber, t.docNumber), sql`${tickets.id} <> ${t.id}`));
}

export { companies };
