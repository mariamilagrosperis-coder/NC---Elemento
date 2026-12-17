import { and, eq, inArray, ilike, or } from "drizzle-orm";
import { db } from "../../db";
import { companies, customers, sourceDocuments, sourceDocumentLines, products, tickets, ticketCreditNotes, creditNotes } from "../../db/schema";
import type { ErpProvider, SapCompany, SapDocument } from "./types";

/** Simula SAP con los maestros y comprobantes locales. Útil para pruebas y para la Fase 1. */
export class MockSapProvider implements ErpProvider {
  readonly name = "Proveedor local de prueba (simulación SAP)";
  async testConnection(company: SapCompany) { return { ok: true, message: `Simulación activa para ${company}. No hay conexión real con SAP.` }; }
  async searchBusinessPartners(_c: SapCompany, q: string) {
    const rows = await db.select().from(customers).where(or(ilike(customers.businessName, `%${q}%`), ilike(customers.code, `%${q}%`), ilike(customers.cuit, `%${q}%`))).limit(20);
    return rows.map((r) => ({ cardCode: r.code, cardName: r.businessName, federalTaxId: r.cuit }));
  }
  private async toDoc(d: typeof sourceDocuments.$inferSelect, company: SapCompany): Promise<SapDocument> {
    const [c] = await db.select().from(customers).where(eq(customers.id, d.customerId));
    const lines = await db.select({ l: sourceDocumentLines, p: products }).from(sourceDocumentLines).innerJoin(products, eq(products.id, sourceDocumentLines.productId)).where(eq(sourceDocumentLines.sourceDocumentId, d.id));
    const ncs = await db.select({ nc: creditNotes }).from(tickets).innerJoin(ticketCreditNotes, eq(ticketCreditNotes.ticketId, tickets.id)).innerJoin(creditNotes, eq(creditNotes.id, ticketCreditNotes.creditNoteId))
      .where(and(eq(tickets.companyId, d.companyId), eq(tickets.docPointOfSale, d.pointOfSale), eq(tickets.docNumber, d.number)));
    return {
      company, docEntry: d.sapDocEntry ?? d.number, docNum: d.number, docType: d.docType, letter: d.letter, pointOfSale: d.pointOfSale, folioNumber: d.number,
      cardCode: c.code, cardName: c.businessName, docDate: d.issueDate, currency: d.currency, docTotal: Number(d.total),
      lines: lines.map((x) => ({ lineNum: x.l.lineNum, itemCode: x.p.code, description: x.p.description, quantity: Number(x.l.quantity), price: Number(x.l.unitPrice), discountPercent: Number(x.l.discountPct), warehouseCode: x.l.warehouseCode ?? undefined })),
      linkedCreditNotes: ncs.map((n) => ({ docEntry: n.nc.sapDocEntry ?? n.nc.number, docNum: n.nc.number, docTotal: Number(n.nc.amount), docDate: n.nc.issueDate })),
    };
  }
  async listInvoices(company: SapCompany, cardCode: string) {
    const [comp] = await db.select().from(companies).where(eq(companies.code, company));
    const [c] = await db.select().from(customers).where(eq(customers.code, cardCode));
    if (!comp || !c) return [];
    const docs = await db.select().from(sourceDocuments).where(and(eq(sourceDocuments.companyId, comp.id), eq(sourceDocuments.customerId, c.id), inArray(sourceDocuments.docType, ["FC", "FCE"])));
    return Promise.all(docs.map((d) => this.toDoc(d, company)));
  }
  async getInvoice(company: SapCompany, docEntry: number) {
    const [comp] = await db.select().from(companies).where(eq(companies.code, company));
    const [d] = await db.select().from(sourceDocuments).where(and(eq(sourceDocuments.companyId, comp.id), eq(sourceDocuments.number, docEntry)));
    return d ? this.toDoc(d, company) : null;
  }
  async createCreditNoteDraft() { return { draftDocEntry: Math.floor(Math.random() * 1e6) }; }
}
