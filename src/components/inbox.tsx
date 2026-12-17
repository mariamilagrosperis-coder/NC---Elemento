import { myPendingActions, listTickets } from "@/server/services/queries";
import type { CurrentUser } from "@/server/auth/permissions";
import { TicketTable, nextActionLabel } from "./ticket-table";
import { Section } from "./ui/basic";
import { db } from "@/server/db";
import { tickets, tasks } from "@/server/db/schema";
import { and, eq, inArray } from "drizzle-orm";

/** Bandeja por tipo de etapa: tareas propias + vista de las que están en curso en el resto del equipo. */
export async function Inbox({ user, stageTypes, title, othersTitle }: { user: CurrentUser; stageTypes: string[]; title: string; othersTitle?: string }) {
  const mine = await myPendingActions(user, stageTypes);
  const ids = (await db.selectDistinct({ id: tasks.ticketId }).from(tasks).where(and(eq(tasks.status, "ABIERTA"), inArray(tasks.stageType, stageTypes)))).map((x) => x.id);
  const others = ids.length ? (await listTickets(user, { pageSize: 100 })).rows.filter((r) => ids.includes(r.id) && !mine.tasks.some((m) => m.id === r.id)) : [];
  return (
    <div className="space-y-6">
      <Section title={`${title} (${mine.tasks.length})`}>
        <TicketTable rows={mine.tasks.map((r) => ({ ...r, stageDueAt: r.taskDueAt, stageStartedAt: r.taskCreatedAt, nextAction: nextActionLabel(r.stageType) + (r.delegated ? " (delegada)" : "") }))} empty="No hay tareas pendientes en tu bandeja." />
      </Section>
      {othersTitle && others.length > 0 && <Section title={`${othersTitle} (${others.length})`}><TicketTable rows={others} /></Section>}
    </div>
  );
}
export { tickets };
