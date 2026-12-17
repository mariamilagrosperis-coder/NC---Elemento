/** Utilidades para ejecutar circuitos completos desde el seed de demostración y las pruebas. */
import { and, eq, asc, desc } from "drizzle-orm";
import type { Tx } from "../db";
import * as s from "../db/schema";
import { loadUserContext } from "../auth/permissions";
import { createTicket } from "../services/tickets";
import { completeTask, currentOpenTask, requestInformation } from "../workflow/engine";
import { completeLogistics, confirmReception, registerCreditNote, updateLogistics, registerRebilling } from "../services/operations";
import type { Outcome } from "../workflow/types";

export function driver(tx: Tx) {
  const as = async (username: string) => {
    const [u] = await tx.select().from(s.users).where(eq(s.users.username, username));
    if (!u) throw new Error(`usuario ${username} inexistente`);
    return (await loadUserContext(u.id, tx))!;
  };
  const reason = async (code: string) => (await tx.select().from(s.creditNoteReasons).where(eq(s.creditNoteReasons.code, code)))[0];
  const company = async (code: string) => (await tx.select().from(s.companies).where(eq(s.companies.code, code)))[0];
  const ticket = async (id: string) => (await tx.select().from(s.tickets).where(eq(s.tickets.id, id)))[0];
  const docOf = async (customerIdx: number, k = 0) => {
    const custs = await tx.select().from(s.customers).orderBy(asc(s.customers.code));
    const c = custs[customerIdx];
    const docs = await tx.select().from(s.sourceDocuments).where(eq(s.sourceDocuments.customerId, c.id)).orderBy(asc(s.sourceDocuments.number));
    const d = docs[k];
    const lines = d ? await tx.select({ l: s.sourceDocumentLines, p: s.products }).from(s.sourceDocumentLines).innerJoin(s.products, eq(s.products.id, s.sourceDocumentLines.productId)).where(eq(s.sourceDocumentLines.sourceDocumentId, d.id)) : [];
    return { customer: c, doc: d, lines };
  };

  async function create(username: string, reasonCode: string, o: {
    customerIdx?: number; docIdx?: number; withDoc?: boolean; withdrawal?: boolean; scope?: "TOTAL" | "PARCIAL"; items?: number; claim?: number;
    amount?: number; requiresLogistics?: boolean; submit?: boolean; description?: string; priority?: "BAJA" | "MEDIA" | "ALTA" | "URGENTE"; confirmDuplicate?: boolean;
  } = {}) {
    const user = await as(username);
    const r = await reason(reasonCode);
    const { customer, doc, lines } = await docOf(o.customerIdx ?? 0, o.docIdx ?? 0);
    const [comp] = await tx.select().from(s.companies).where(eq(s.companies.id, doc.companyId));
    const items = lines.slice(0, o.items ?? 0).map((x) => ({
      productCode: x.p.code, description: x.p.description, uom: "PAR", qtyInvoiced: Number(x.l.quantity), qtyClaimed: o.claim ?? 12,
      qtyToReturn: o.claim ?? 12, unitPriceOriginal: Number(x.l.unitPrice), unitPriceCorrect: Number(x.l.unitPrice) * 0.9, estimatedAmount: (o.claim ?? 12) * Number(x.l.unitPrice),
    }));
    const withDoc = o.withDoc ?? true;
    const res = await createTicket(tx, user, {
      origin: "RECLAMO_CLIENTE", customerId: customer.id, companyId: comp.id, reasonId: r.id,
      docType: withDoc ? doc.docType : undefined, docRef: withDoc ? `${doc.pointOfSale}-${doc.number}` : undefined, docDate: withDoc ? doc.issueDate : undefined,
      description: o.description ?? `Caso de prueba ${r.name}: el cliente informa el problema con la mercadería del comprobante.`,
      withdrawal: o.withdrawal ?? false, scope: o.scope ?? (items.length ? "PARCIAL" : "TOTAL"), priority: o.priority ?? "MEDIA",
      estimatedAmount: o.amount ?? (items.reduce((a, i) => a + i.estimatedAmount, 0) || 150000), requiresLogistics: o.requiresLogistics ?? false, items,
      confirmDuplicate: o.confirmDuplicate ?? true,
    }, { submit: o.submit ?? true });
    return res.ticket;
  }

  async function act(username: string, ticketId: string, outcome: Outcome, comment?: string) {
    const task = await currentOpenTask(tx, ticketId);
    if (!task) throw new Error("sin tarea abierta");
    await completeTask(tx, await as(username), { ticketId, taskId: task.id, outcome, comment });
  }
  async function askInfo(username: string, ticketId: string, question = "Por favor adjunte fotos de la mercadería y confirme cantidades.") {
    const task = await currentOpenTask(tx, ticketId);
    return requestInformation(tx, await as(username), { ticketId, taskId: task!.id, question });
  }
  async function logistics(username: string, ticketId: string) {
    const u = await as(username);
    await updateLogistics(tx, u, ticketId, { needsPickup: true, address: "Av. Ficticia 123, CABA", contactName: "Compras", contactPhone: "011 4000-0000", scheduledDate: "2026-12-10", carrier: "Transporte de prueba", status: "RETIRO_COORDINADO" });
    await updateLogistics(tx, u, ticketId, { needsPickup: true, address: "Av. Ficticia 123, CABA", scheduledDate: "2026-12-10", carrier: "Transporte de prueba", status: "EN_TRANSITO", pickedUpAt: "2026-12-10" });
    await completeLogistics(tx, u, ticketId);
  }
  async function receive(username: string, ticketId: string, opts: { partial?: boolean; warehouse?: string; noMovement?: boolean } = {}) {
    const items = await tx.select().from(s.ticketItems).where(eq(s.ticketItems.ticketId, ticketId));
    return confirmReception(tx, await as(username), ticketId, opts.noMovement ? { hasStockMovement: false } : {
      hasStockMovement: true, warehouseCode: opts.warehouse ?? "01",
      items: items.map((it, i) => ({ ticketItemId: it.id, qtyReceived: opts.partial && i === 0 ? Number(it.qtyToReturn) - 2 : Number(it.qtyToReturn) })),
    });
  }
  let ncNumber = 3000;
  async function bill(username: string, ticketId: string, o: { number?: number; isFinal?: boolean; amount?: number } = {}) {
    const t = await ticket(ticketId);
    return registerCreditNote(tx, await as(username), ticketId, {
      companyId: t.companyId, docType: "NC", letter: "A", pointOfSale: 2, number: o.number ?? ++ncNumber, issueDate: "2026-12-15",
      amount: o.amount ?? Number(t.estimatedAmount ?? 1000), currency: "ARS", referenceDocument: `FC A 0002-${String(t.docNumber ?? 0).padStart(8, "0")}`, isFinal: o.isFinal ?? true,
    });
  }
  async function rebill(username: string, ticketId: string) {
    await registerRebilling(tx, await as(username), ticketId, { document: "FCE A 0002-00061001", date: "2026-12-16" });
  }
  async function openTask(ticketId: string) { return currentOpenTask(tx, ticketId); }
  async function lastApproval(ticketId: string) {
    return (await tx.select().from(s.approvals).where(eq(s.approvals.ticketId, ticketId)).orderBy(desc(s.approvals.createdAt)).limit(1))[0];
  }
  async function pendingInfo(ticketId: string) {
    return (await tx.select().from(s.informationRequests).where(and(eq(s.informationRequests.ticketId, ticketId), eq(s.informationRequests.status, "PENDIENTE"))))[0];
  }
  return { as, reason, company, ticket, create, act, askInfo, logistics, receive, bill, rebill, openTask, lastApproval, pendingInfo };
}
