import { requireUser } from "@/server/auth/session";
import { myPendingActions } from "@/server/services/queries";
import { PageHeader, Section } from "@/components/ui/basic";
import { TicketTable, nextActionLabel } from "@/components/ticket-table";

export default async function Page() {
  const u = await requireUser();
  const p = await myPendingActions(u);
  return (
    <>
      <PageHeader title="Mis acciones pendientes" subtitle="Tareas asignadas a vos, a tu rol o por delegación, y consultas que debés responder." />
      <div className="space-y-6">
        <Section title={`Solicitudes de información a responder (${p.info.length})`}><TicketTable rows={p.info.map((r) => ({ ...r, nextAction: "Responder información" }))} empty="No tenés consultas pendientes." /></Section>
        <Section title={`Tareas del circuito (${p.tasks.length})`}><TicketTable rows={p.tasks.map((r) => ({ ...r, stageDueAt: r.taskDueAt, stageStartedAt: r.taskCreatedAt, nextAction: nextActionLabel(r.stageType) + (r.delegated ? " (delegada)" : "") }))} empty="No tenés tareas pendientes." /></Section>
        {p.rejected.length > 0 && <Section title={`Solicitudes rechazadas a cancelar (${p.rejected.length})`}><TicketTable rows={p.rejected.map((r) => ({ ...r, nextAction: "Revisar el rechazo y cancelar" }))} /></Section>}
      </div>
    </>
  );
}
