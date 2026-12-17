import Link from "next/link";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { ticketVisibility } from "@/server/auth/permissions";
import { PageHeader } from "@/components/ui/basic";
import { SemaphoreDot } from "@/components/ui/badges";
import { fmtDateTime, TZ, fullName } from "@/lib/format";

export default async function Page() {
  const u = await requireUser("ticket.view.all", "ticket.view.department", "approval.act");
  const rows = await db.select({ task: s.tasks, number: s.tickets.number, customer: s.customers.businessName, status: s.tickets.status, a: s.users })
    .from(s.tasks).innerJoin(s.tickets, eq(s.tickets.id, s.tasks.ticketId)).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId)).leftJoin(s.users, eq(s.users.id, s.tasks.assigneeId))
    .where(and(inArray(s.tasks.status, ["ABIERTA", "EN_ESPERA"]), isNotNull(s.tasks.dueAt), ticketVisibility(u))).orderBy(asc(s.tasks.dueAt));
  const day = (d: Date) => new Intl.DateTimeFormat("es-AR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "long" }).format(d);
  const now = new Date();
  const groups = new Map<string, typeof rows>();
  for (const r of rows) { const k = r.task.dueAt! < now ? "Vencidas" : day(r.task.dueAt!); groups.set(k, [...(groups.get(k) ?? []), r]); }
  return (
    <>
      <PageHeader title="Calendario de vencimientos" subtitle="Vencimientos de etapas en curso según SLA en días hábiles (feriados configurables)." />
      <div className="space-y-5">{[...groups.entries()].map(([k, list]) => (
        <section key={k} className="card"><div className={`card-h ${k === "Vencidas" ? "bg-red-50" : ""}`}><h2 className="card-t capitalize">{k} <span className="text-gray-500">({list.length})</span></h2></div>
          <ul className="divide-y divide-gray-100">{list.map((r) => (
            <li key={r.task.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm"><SemaphoreDot startedAt={r.task.createdAt} dueAt={r.task.dueAt} status={r.status} />
              <Link href={`/solicitudes/${r.task.ticketId}`} className="font-medium text-brand-700">{r.number}</Link><span>{r.customer}</span><span className="text-gray-600">· {r.task.stageName}</span>
              <span className="ml-auto text-xs text-gray-500">{r.a ? fullName(r.a) : `Rol ${r.task.roleCode}`} · vence {fmtDateTime(r.task.dueAt)}{r.task.status === "EN_ESPERA" ? " · en espera de información" : ""}</span></li>))}</ul></section>))}
        {!rows.length && <p className="muted">No hay vencimientos pendientes.</p>}
      </div>
    </>
  );
}
