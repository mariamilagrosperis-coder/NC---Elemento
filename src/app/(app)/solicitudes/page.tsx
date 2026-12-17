import Link from "next/link";
import { requireUser, can } from "@/server/auth/session";
import { listTickets, type TicketFilters as F } from "@/server/services/queries";
import { PageHeader, Pagination } from "@/components/ui/basic";
import { TicketTable, nextActionLabel } from "@/components/ticket-table";
import { TicketFilters } from "@/components/ticket-filters";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("ticket.view.own");
  const p = await searchParams;
  const res = await listTickets(u, p as F);
  const mine = p.scope === "mine";
  return (
    <>
      <PageHeader title={mine ? "Mis solicitudes" : "Todas las solicitudes"} subtitle={mine ? "Solicitudes creadas por vos." : "Solicitudes visibles según tu perfil."}
        actions={can(u, "ticket.create") && <Link href="/solicitudes/nueva" className="btn-primary">+ Nueva solicitud</Link>} />
      <TicketFilters params={p} action="/solicitudes" exportable={can(u, "reports.export")} />
      <div className="card p-2">
        <TicketTable rows={res.rows.map((r) => ({ ...r, nextAction: nextActionLabel(null, r.status) === "—" ? (r.currentStageName ?? "—") : nextActionLabel(null, r.status) }))} />
        <Pagination page={res.page} size={res.size} total={res.total} params={p} />
      </div>
    </>
  );
}
