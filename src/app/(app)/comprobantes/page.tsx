import Link from "next/link";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { fmtDate, fmtMoney } from "@/lib/format";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; companyId?: string }> }) {
  const u = await requireUser("documents.view");
  const { q, companyId } = await searchParams;
  const n = Number((q ?? "").replace(/\D/g, ""));
  const comps = await db.select().from(s.companies);
  const rows = await db.select({ d: s.sourceDocuments, company: s.companies.code, customer: s.customers.businessName, code: s.customers.code,
    ncCount: sql<number>`(select count(*) from tickets t join ticket_credit_notes tc on tc.ticket_id = t.id where t.company_id = ${s.sourceDocuments.companyId} and t.doc_point_of_sale = ${s.sourceDocuments.pointOfSale} and t.doc_number = ${s.sourceDocuments.number})`,
    openTickets: sql<number>`(select count(*) from tickets t where t.source_document_id = ${s.sourceDocuments.id} and t.status in ('EN_PROCESO','PENDIENTE_INFORMACION'))` })
    .from(s.sourceDocuments).innerJoin(s.companies, eq(s.companies.id, s.sourceDocuments.companyId)).innerJoin(s.customers, eq(s.customers.id, s.sourceDocuments.customerId))
    .where(and(companyId ? eq(s.sourceDocuments.companyId, companyId) : undefined, q ? or(ilike(s.customers.businessName, `%${q}%`), ilike(s.customers.code, `%${q}%`), n ? eq(s.sourceDocuments.number, n) : undefined) : undefined))
    .orderBy(desc(s.sourceDocuments.issueDate)).limit(200);
  return (
    <>
      <PageHeader title="Comprobantes" subtitle="Facturas y documentos de origen (referencia SAP: OINV / INV1, ODLN, ORDR). Clave: sociedad + tipo + letra + punto de venta + número."
        actions={can(u, "documents.manage") && <Link className="btn-secondary" href="/admin/importaciones?tipo=comprobantes">Importar comprobantes</Link>} />
      <form className="mb-4 flex flex-wrap gap-2"><input name="q" defaultValue={q} className="input max-w-sm" placeholder="Número, cliente o código" />
        <select name="companyId" defaultValue={companyId ?? ""} className="input w-auto"><option value="">Todas las sociedades</option>{comps.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select><button className="btn-secondary">Buscar</button></form>
      <div className="card overflow-x-auto"><table className="table"><thead><tr><th>Sociedad</th><th>Tipo</th><th>Comprobante</th><th>Fecha</th><th>Cliente</th><th className="text-right">Total</th><th className="text-right">Solicitudes abiertas</th><th className="text-right">NC registradas</th><th>Origen</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.d.id}><td>{r.company}</td><td>{r.d.docType}</td><td className="font-medium">{r.d.letter} {r.d.pointOfSale}-{r.d.number}</td><td>{fmtDate(r.d.issueDate)}</td><td>{r.code} · {r.customer}</td>
          <td className="text-right">{fmtMoney(r.d.total, r.d.currency)}</td><td className="text-right">{r.openTickets}</td><td className={`text-right ${Number(r.ncCount) ? "font-semibold text-amber-700" : ""}`}>{r.ncCount}</td><td className="text-xs">{r.d.source}</td></tr>)}</tbody></table></div>
    </>
  );
}
