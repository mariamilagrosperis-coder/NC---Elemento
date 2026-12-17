import Link from "next/link";
import { requireUser, can } from "@/server/auth/session";
import { listTickets, type TicketFilters as F } from "@/server/services/queries";
import { PageHeader, Section, Pagination } from "@/components/ui/basic";
import { TicketFilters } from "@/components/ticket-filters";
import { SemaphoreDot } from "@/components/ui/badges";
import { daysSince, fmtDate, fmtMoney } from "@/lib/format";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("reports.view");
  const p = await searchParams;
  const weekly = p.vista !== "general";
  const res = await listTickets(u, weekly ? { ...p, status: p.status ?? "ABIERTAS", sort: p.sort ?? "antiguedad", pageSize: 200 } as F : p as F);
  return (
    <>
      <PageHeader title="Reportes" subtitle="Exportación a Excel/CSV respetando tus permisos de acceso. Los importes se calculan una vez por solicitud (sin duplicar por artículos ni documentos)."
        actions={<><Link href="/reportes" className={weekly ? "btn-primary" : "btn-secondary"}>Reunión semanal</Link><Link href="/reportes?vista=general" className={!weekly ? "btn-primary" : "btn-secondary"}>Listado general</Link></>} />
      <TicketFilters params={p} action="/reportes" exportable={can(u, "reports.export")} extra={!weekly ? <input type="hidden" name="vista" value="general" /> : undefined} />
      <Section title={weekly ? `Seguimiento semanal de notas de crédito — ${res.total} solicitudes abiertas` : "Listado"}>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th></th><th>Ticket</th><th>Cliente</th><th>Motivo</th><th>Etapa / responsable</th><th className="text-right">Antigüedad</th><th>Vencimiento</th><th className="text-right">Importe</th><th>Próximo paso</th></tr></thead>
          <tbody>{res.rows.map((r) => <tr key={r.id}><td><SemaphoreDot startedAt={r.stageStartedAt} dueAt={r.stageDueAt} status={r.status} /></td>
            <td className="font-medium"><Link className="text-brand-700" href={`/solicitudes/${r.id}`}>{r.number}</Link></td><td>{r.customerName}</td><td className="text-xs">{r.reasonCode} {r.reasonName}</td>
            <td className="text-xs">{r.currentStageName}<div className="text-gray-500">{r.assigneeFirst ? `${r.assigneeFirst} ${r.assigneeLast}` : "Equipo del rol"}</div></td>
            <td className="text-right">{daysSince(r.createdAt)} d</td><td className="text-xs">{fmtDate(r.stageDueAt)}</td><td className="text-right">{fmtMoney(r.estimatedAmount, r.currency)}</td>
            <td className="text-xs">{r.status === "PENDIENTE_INFORMACION" ? "Solicitante debe responder" : r.status === "RECHAZADA" ? "Solicitante debe cancelar" : r.currentStageName ?? "—"}</td></tr>)}</tbody></table></div>
        {!weekly && <Pagination page={res.page} size={res.size} total={res.total} params={p} />}
      </Section>
    </>
  );
}
