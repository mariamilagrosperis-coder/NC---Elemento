import { and, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { requireUser } from "@/server/auth/session";
import { PageHeader, Section } from "@/components/ui/basic";
import { Inbox } from "@/components/inbox";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { LOGISTICS_STATUS } from "@/lib/constants";
import { fmtDate } from "@/lib/format";

export default async function Page() {
  const u = await requireUser("logistics.manage");
  const ops = await db.select({ op: s.logisticsOperations, number: s.tickets.number, customer: s.customers.businessName, status: s.tickets.status }).from(s.logisticsOperations)
    .innerJoin(s.tickets, eq(s.tickets.id, s.logisticsOperations.ticketId)).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(inArray(s.tickets.status, ["EN_PROCESO", "PENDIENTE_INFORMACION"]))).orderBy(s.logisticsOperations.scheduledDate);
  return (
    <>
      <PageHeader title="Logística y devoluciones" subtitle="Coordinación de retiros, traslados a fábrica y seguimiento de la mercadería." />
      <Inbox user={u} stageTypes={["LOGISTICA", "VALIDACION"]} title="Tareas logísticas a mi cargo" othersTitle="Otras tareas logísticas en curso" />
      <Section title="Seguimiento de retiros activos" className="mt-6">
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Ticket</th><th>Cliente</th><th>Estado logístico</th><th>Fecha programada</th><th>Transporte</th><th>Dirección</th><th>Incidencias</th></tr></thead>
          <tbody>{ops.map((o) => <tr key={o.op.id}><td><Link className="font-medium text-brand-700" href={`/solicitudes/${o.op.ticketId}`}>{o.number}</Link></td><td>{o.customer}</td>
            <td><span className="badge bg-sky-50 text-sky-700">{LOGISTICS_STATUS[o.op.status]}</span></td><td>{fmtDate(o.op.scheduledDate)}</td><td>{o.op.carrier ?? "—"}</td><td className="text-xs">{o.op.address ?? "—"}</td><td className="text-xs text-amber-700">{o.op.incidents ?? ""}</td></tr>)}
            {!ops.length && <tr><td colSpan={7} className="text-center text-gray-500">Sin retiros activos.</td></tr>}</tbody></table></div>
      </Section>
    </>
  );
}
