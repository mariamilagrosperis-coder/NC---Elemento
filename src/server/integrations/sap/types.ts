/**
 * Capa de integración desacoplada con SAP Business One (HANA). La aplicación usa SIEMPRE esta interfaz:
 * - MockSapProvider: proveedor local de prueba (lee los comprobantes cargados en la base).
 * - ServiceLayerProvider: proveedor real vía SAP B1 Service Layer (solo lectura salvo autorización expresa).
 */
export type SapCompany = "STS" | "RIAG";
export type SapBusinessPartner = { cardCode: string; cardName: string; federalTaxId?: string; salesPersonCode?: number };
export type SapDocumentLine = { lineNum: number; itemCode: string; description: string; quantity: number; price: number; discountPercent: number; warehouseCode?: string; taxCode?: string; batch?: string };
export type SapDocument = {
  company: SapCompany; docEntry: number; docNum: number; docType: string; letter?: string; pointOfSale?: number; folioNumber?: number;
  cardCode: string; cardName: string; docDate: string; currency: string; docTotal: number; vatSum?: number; lines: SapDocumentLine[];
  linkedCreditNotes: { docEntry: number; docNum: number; docTotal: number; docDate: string }[];
};
export type CreditNoteDraftRequest = { company: SapCompany; baseInvoiceDocEntry: number; lines: { baseLine: number; quantity: number; price?: number }[]; comments: string; idempotencyKey: string };

export interface ErpProvider {
  readonly name: string;
  testConnection(company: SapCompany): Promise<{ ok: boolean; message: string }>;
  searchBusinessPartners(company: SapCompany, q: string): Promise<SapBusinessPartner[]>;
  listInvoices(company: SapCompany, cardCode: string): Promise<SapDocument[]>;
  getInvoice(company: SapCompany, docEntry: number): Promise<SapDocument | null>;
  /** Fase 4 — solo con SAP_ALLOW_WRITE=true y autorización de Elemento. Genera un BORRADOR, nunca un documento definitivo. */
  createCreditNoteDraft(req: CreditNoteDraftRequest): Promise<{ draftDocEntry: number }>;
}
