import Link from "next/link";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { myPendingActions, listTickets } from "@/server/services/queries";
import { ticketVisibility } from "@/server/auth/permissions";
import { PageHeader, Kpi, Section, Empty } from "@/components/ui/basic";
import { TicketTable, nextActionLabel } from "@/components/ticket-table";
import { fmtDateTime } from "@/lib/format";

export default async function Home() {
  const u = await requireUser();
  const pending = await myPendingActions(u);
  const mine = await db.select({ status: s.tickets.status, n: count() }).from(s.tickets).where(eq(s.tickets.requesterId, u.id)).groupBy(s.tickets.status);
  const c = (st: string[]) => mine.filter((m) => st.includes(m.status)).reduce((a, m) => a + Number(m.n), 0);
  const open = await listTickets(u, { scope: "mine", status: "ABIERTAS", pageSize: 8 });
  const approvalsPending = pending.tasks.filter((t) => t.stageType === "APROBACION" || t.stageType === "VALIDACION").length;
  const overdue = pending.tasks.filter((t) => t.taskDueAt && t.taskDueAt < new Date()).length;
  const notifs = await db.select().from(s.notifications).where(eq(s.notifications.userId, u.id)).orderBy(desc(s.notifications.createdAt)).limit(6);
  const vis = ticketVisibility(u);
  const activity = await db.select({ h: s.ticketHistory, number: s.tickets.number, first: s.users.firstName, last: s.users.lastName }).from(s.ticketHistory)
    .innerJoin(s.tickets, eq(s.tickets.id, s.ticketHistory.ticketId)).leftJoin(s.users, eq(s.users.id, s.ticketHistory.userId))
    .where(and(vis, sql`${s.ticketHistory.action} not in ('COMENTARIO')`)).orderBy(desc(s.ticketHistory.createdAt)).limit(8);
  const actionRows = [
    ...pending.info.map((r) => ({ ...r, nextAction: "Responder solicitud de información" })),
    ...pending.rejected.map((r) => ({ ...r, nextAction: "Cancelar solicitud rechazada" })),
    ...pending.tasks.map((r) => ({ ...r, nextAction: nextActionLabel(r.stageType) + (r.delegated ? " (delegada)" : "") })),
  ];
  return (
    <>
      <PageHeader title={`Hola, ${u.firstName}`} subtitle="Resumen de tu actividad en el circuito de notas de crédito."
        actions={can(u, "ticket.create") && <Link href="/solicitudes/nueva" className="btn-primary">+ Nueva solicitud</Link>} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Mis acciones pendientes" value={actionRows.length} href="/pendientes" tone={actionRows.length ? "amber" : undefined} />
        <Kpi label="Aprobaciones pendientes" value={approvalsPending} href="/aprobaciones" />
        <Kpi label="Pendientes de información" value={pending.info.length} href="/pendientes" tone={pending.info.length ? "amber" : undefined} />
        <Kpi label="Vencidas a mi cargo" value={overdue} href="/pendientes" tone={overdue ? "red" : "green"} />
        <Kpi label="Mis solicitudes abiertas" value={c(["EN_PROCESO", "PENDIENTE_INFORMACION", "RECHAZADA", "BORRADOR"])} href="/solicitudes?scope=mine&status=ABIERTAS" />
        <Kpi label="Mis solicitudes completadas" value={c(["COMPLETADA"])} href="/solicitudes?scope=mine&status=COMPLETADA" tone="green" />
      </div>
      <form action="/solicitudes" className="mb-6 flex gap-2">
        <input name="q" className="input max-w-md" placeholder="Buscar por ticket, cliente, comprobante…" aria-label="Buscar" />
        <button className="btn-secondary">Buscar</button>
      </form>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Section title="Mis acciones pendientes" actions={<Link href="/pendientes" className="text-xs text-brand-700 hover:underline">Ver todas</Link>}>
            <TicketTable rows={actionRows.slice(0, 8)} empty="No tenés acciones pendientes. ¡Bien!" showAmount={false} />
          </Section>
          <Section title="Mis solicitudes abiertas" actions={<Link href="/solicitudes?scope=mine" className="text-xs text-brand-700 hover:underline">Ver todas</Link>}>
            <TicketTable rows={open.rows.map((r) => ({ ...r, nextAction: nextActionLabel(null, r.status) }))} empty="No tenés solicitudes abiertas." />
          </Section>
        </div>
        <div className="space-y-6">
          <Section title="Últimas notificaciones" actions={<Link href="/notificaciones" className="text-xs text-brand-700 hover:underline">Ver todas</Link>}>
            {notifs.length ? <ul className="space-y-3">{notifs.map((n) => (
              <li key={n.id} className="text-sm"><Link href={n.link ?? "#"} className={n.readAt ? "text-gray-600" : "font-medium text-gray-900"}>{n.title}</Link>
                <div className="text-xs text-gray-500">{fmtDateTime(n.createdAt)}</div></li>))}</ul> : <Empty>Sin notificaciones.</Empty>}
          </Section>
          <Section title="Actividad reciente">
            {activity.length ? <ul className="space-y-3">{activity.map((a) => (
              <li key={a.h.id} className="text-sm"><Link className="font-medium text-brand-700" href={`/solicitudes/${a.h.ticketId}`}>{a.number}</Link> · <span className="text-gray-700">{a.h.description}</span>
                <div className="text-xs text-gray-500">{fmtDateTime(a.h.createdAt)}{a.first ? ` · ${a.first} ${a.last}` : ""}</div></li>))}</ul> : <Empty>Sin actividad.</Empty>}
          </Section>
        </div>
      </div>
    </>
  );
}
