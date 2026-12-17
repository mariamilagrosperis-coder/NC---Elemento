import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader, Kpi, Section } from "@/components/ui/basic";
import { QUALITY_STATUS } from "@/lib/constants";
import { fmtDate, fmtNumber } from "@/lib/format";

export default async function Page() {
  await requireUser("quality.manage", "quality.view");
  const rows = await db.select({ q: s.qualityCases, number: s.tickets.number, customer: s.customers.businessName }).from(s.qualityCases)
    .innerJoin(s.tickets, eq(s.tickets.id, s.qualityCases.ticketId)).innerJoin(s.customers, eq(s.customers.id, s.qualityCases.customerId)).orderBy(desc(s.qualityCases.createdAt));
  const open = rows.filter((r) => r.q.status !== "CERRADO").length;
  return (
    <>
      <PageHeader title="Control de Calidad" subtitle="Casos generados automáticamente al emitirse NC por media fallada. Se gestionan en forma independiente a la NC, pero vinculados." />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4"><Kpi label="Casos totales" value={rows.length} /><Kpi label="Abiertos" value={open} tone={open ? "amber" : "green"} /><Kpi label="Cerrados" value={rows.length - open} /></div>
      <Section title="Casos">
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Caso</th><th>Ticket NC</th><th>Cliente</th><th>Artículos</th><th>Tipo de falla</th><th className="text-right">Reclamado / recibido</th><th>Estado</th><th>Apertura</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.q.id}><td><Link className="font-medium text-brand-700" href={`/calidad/${r.q.id}`}>{r.q.number}</Link></td><td><Link href={`/solicitudes/${r.q.ticketId}`} className="text-brand-700">{r.number}</Link></td>
            <td>{r.customer}</td><td className="text-xs">{r.q.productCodes}</td><td>{r.q.defectType ?? "—"}</td><td className="text-right">{fmtNumber(r.q.qtyClaimed)} / {fmtNumber(r.q.qtyReceived)}</td>
            <td><span className="badge bg-sky-50 text-sky-700">{QUALITY_STATUS[r.q.status]}</span></td><td>{fmtDate(r.q.createdAt)}</td></tr>)}
            {!rows.length && <tr><td colSpan={8} className="text-center text-gray-500">Sin casos.</td></tr>}</tbody></table></div>
      </Section>
    </>
  );
}
