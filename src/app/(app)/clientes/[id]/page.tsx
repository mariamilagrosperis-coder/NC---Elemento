import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { listTickets } from "@/server/services/queries";
import { PageHeader, Section } from "@/components/ui/basic";
import { TicketTable } from "@/components/ticket-table";
import { fmtDate, fmtMoney, fullName } from "@/lib/format";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("customers.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, id));
  if (!c) notFound();
  const addr = await db.select().from(s.customerAddresses).where(eq(s.customerAddresses.customerId, id));
  const staff = await db.select({ kind: s.customerAssignments.kind, u: s.users }).from(s.customerAssignments).innerJoin(s.users, eq(s.users.id, s.customerAssignments.userId)).where(eq(s.customerAssignments.customerId, id));
  const docs = await db.select({ d: s.sourceDocuments, company: s.companies.code }).from(s.sourceDocuments).innerJoin(s.companies, eq(s.companies.id, s.sourceDocuments.companyId)).where(eq(s.sourceDocuments.customerId, id)).orderBy(desc(s.sourceDocuments.issueDate));
  const t = await listTickets(u, { customerId: id, pageSize: 50 });
  return (
    <>
      <PageHeader title={c.businessName} subtitle={`${c.code} · CUIT ${c.cuit}`} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Section title="Datos">
          <dl className="space-y-2 text-sm"><div><dt className="text-xs text-gray-500">Correo / teléfono</dt><dd>{c.email ?? "—"} · {c.phone ?? "—"}</dd></div>
            {addr.map((a) => <div key={a.id}><dt className="text-xs text-gray-500">Dirección ({a.label})</dt><dd>{a.street}, {a.city} {a.province} · {a.contactName} {a.contactPhone}</dd></div>)}
            {staff.map((x) => <div key={x.kind + x.u.id}><dt className="text-xs text-gray-500">{{ VENDEDOR: "Vendedor", ANALISTA: "Analista comercial", CTA_CTE: "Cuentas corrientes" }[x.kind]}</dt><dd>{fullName(x.u)}</dd></div>)}</dl>
        </Section>
        <Section title={`Comprobantes (${docs.length})`} className="xl:col-span-2">
          <table className="table"><thead><tr><th>Sociedad</th><th>Comprobante</th><th>Fecha</th><th className="text-right">Total</th></tr></thead>
            <tbody>{docs.map((d) => <tr key={d.d.id}><td>{d.company}</td><td>{d.d.docType} {d.d.letter} {d.d.pointOfSale}-{d.d.number}</td><td>{fmtDate(d.d.issueDate)}</td><td className="text-right">{fmtMoney(d.d.total, d.d.currency)}</td></tr>)}</tbody></table>
        </Section>
      </div>
      <Section title="Solicitudes del cliente" className="mt-6"><TicketTable rows={t.rows} /></Section>
    </>
  );
}
