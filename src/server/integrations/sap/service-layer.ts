/**
 * Proveedor SAP Business One Service Layer (OData v4 en /b1s/v2). Las credenciales viven SOLO en variables de
 * entorno del backend. Debe usarse un usuario de integración con permisos mínimos y, si SAP no es accesible
 * desde internet, un servicio intermedio dentro de la red corporativa. NUNCA escribir en tablas de SAP directamente.
 */
import type { CreditNoteDraftRequest, ErpProvider, SapCompany, SapDocument } from "./types";

type Conn = { url: string; companyDb: string; user: string; password: string };
function conn(company: SapCompany): Conn {
  const p = `SAP_${company}_`;
  const c = { url: process.env[p + "URL"], companyDb: process.env[p + "COMPANY_DB"], user: process.env[p + "USER"], password: process.env[p + "PASSWORD"] };
  if (!c.url || !c.companyDb || !c.user || !c.password) throw new Error(`Conexión SAP de ${company} no configurada`);
  return c as Conn;
}

export class ServiceLayerProvider implements ErpProvider {
  readonly name = "SAP Business One Service Layer";
  private sessions = new Map<SapCompany, { cookie: string; exp: number }>();

  private async session(company: SapCompany) {
    const s = this.sessions.get(company);
    if (s && s.exp > Date.now()) return s.cookie;
    const c = conn(company);
    const res = await fetch(`${c.url}/b1s/v2/Login`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ CompanyDB: c.companyDb, UserName: c.user, Password: c.password }), signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Login Service Layer ${company}: HTTP ${res.status}`);
    const cookie = (res.headers.getSetCookie?.() ?? []).map((x) => x.split(";")[0]).join("; ");
    const j = (await res.json()) as { SessionTimeout?: number };
    this.sessions.set(company, { cookie, exp: Date.now() + ((j.SessionTimeout ?? 30) - 2) * 60_000 });
    return cookie;
  }

  private async get<T>(company: SapCompany, path: string, attempt = 1): Promise<T> {
    const c = conn(company);
    const res = await fetch(`${c.url}/b1s/v2/${path}`, { headers: { cookie: await this.session(company), Prefer: "odata.maxpagesize=200" }, signal: AbortSignal.timeout(30000) });
    if (res.status === 401 && attempt === 1) { this.sessions.delete(company); return this.get(company, path, 2); }
    if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 500 * attempt)); return this.get(company, path, attempt + 1); }
    if (!res.ok) throw new Error(`Service Layer ${path}: HTTP ${res.status}`);
    return res.json() as Promise<T>;
  }

  async testConnection(company: SapCompany) {
    try { await this.get(company, "CompanyService_GetCompanyInfo"); return { ok: true, message: "Conexión correcta" }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  }
  async searchBusinessPartners(company: SapCompany, q: string) {
    const f = encodeURIComponent(`CardType eq 'C' and (contains(CardName,'${q.replace(/'/g, "''")}') or contains(CardCode,'${q.replace(/'/g, "''")}'))`);
    const r = await this.get<{ value: any[] }>(company, `BusinessPartners?$select=CardCode,CardName,FederalTaxID,SalesPersonCode&$filter=${f}&$top=20`);
    return r.value.map((b) => ({ cardCode: b.CardCode, cardName: b.CardName, federalTaxId: b.FederalTaxID, salesPersonCode: b.SalesPersonCode }));
  }
  private map(company: SapCompany, d: any): SapDocument {
    return {
      company, docEntry: d.DocEntry, docNum: d.DocNum, docType: "FC", pointOfSale: d.PointOfIssueCode ? Number(d.PointOfIssueCode) : undefined, folioNumber: d.FolioNumber,
      letter: d.FolioPrefixString, cardCode: d.CardCode, cardName: d.CardName, docDate: d.DocDate, currency: d.DocCurrency, docTotal: d.DocTotal, vatSum: d.VatSum,
      lines: (d.DocumentLines ?? []).map((l: any) => ({ lineNum: l.LineNum, itemCode: l.ItemCode, description: l.ItemDescription, quantity: l.Quantity, price: l.Price, discountPercent: l.DiscountPercent, warehouseCode: l.WarehouseCode, taxCode: l.TaxCode })),
      linkedCreditNotes: [],
    };
  }
  async listInvoices(company: SapCompany, cardCode: string) {
    const r = await this.get<{ value: any[] }>(company, `Invoices?$filter=${encodeURIComponent(`CardCode eq '${cardCode.replace(/'/g, "''")}'`)}&$orderby=DocDate desc&$top=50`);
    return r.value.map((d) => this.map(company, d));
  }
  async getInvoice(company: SapCompany, docEntry: number) {
    const d = await this.get<any>(company, `Invoices(${Number(docEntry)})`);
    const doc = this.map(company, d);
    // NC vinculadas: líneas de ORIN con BaseType 13 (factura) y BaseEntry = DocEntry
    const ncs = await this.get<{ value: any[] }>(company, `CreditNotes?$select=DocEntry,DocNum,DocTotal,DocDate&$filter=${encodeURIComponent(`DocumentLines/any(l: l/BaseType eq 13 and l/BaseEntry eq ${Number(docEntry)})`)}`).catch(() => ({ value: [] }));
    doc.linkedCreditNotes = ncs.value.map((n) => ({ docEntry: n.DocEntry, docNum: n.DocNum, docTotal: n.DocTotal, docDate: n.DocDate }));
    return doc;
  }
  async createCreditNoteDraft(_req: CreditNoteDraftRequest): Promise<{ draftDocEntry: number }> {
    throw new Error("Escritura en SAP deshabilitada: requiere autorización de Elemento, ambiente de prueba validado y SAP_ALLOW_WRITE=true (Fase 4).");
  }
}
