/** Tareas programadas: cola de correo, recordatorios, vencimientos y escalamientos de SLA. */
import { and, eq, inArray, isNull, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "../db";
import { tasks, tickets, users, correctiveActions } from "../db/schema";
import { notify } from "../notifications/notify";
import { processEmailQueue } from "../notifications/notify";
import { history } from "./audit";

export async function runTick() {
  const now = new Date();
  const open = await db.select({ task: tasks, ticket: tickets }).from(tasks).innerJoin(tickets, eq(tickets.id, tasks.ticketId))
    .where(and(eq(tasks.status, "ABIERTA"), isNotNull(tasks.dueAt)));
  let reminders = 0, escalations = 0;
  for (const { task, ticket } of open) {
    const due = task.dueAt!.getTime(), start = task.createdAt.getTime();
    const ratio = (now.getTime() - start) / Math.max(1, due - start);
    const targets = task.assigneeId ? [task.assigneeId] : [];
    if (ratio >= 0.75 && now.getTime() < due && !task.remindedAt) {
      await db.transaction(async (tx) => {
        await tx.update(tasks).set({ remindedAt: now }).where(eq(tasks.id, task.id));
        await notify(tx, { event: "PROXIMA_VENCER", userIds: targets, ticket, vars: { stage: task.stageName } });
      });
      reminders++;
    }
    if (now.getTime() >= due && !task.escalatedAt) {
      await db.transaction(async (tx) => {
        let manager: string | null = null;
        if (task.assigneeId) [{ managerId: manager }] = await tx.select({ managerId: users.managerId }).from(users).where(eq(users.id, task.assigneeId));
        await tx.update(tasks).set({ escalatedAt: now }).where(eq(tasks.id, task.id));
        await notify(tx, { event: "VENCIDA", userIds: [...targets, manager, ticket.requesterId], ticket, vars: { stage: task.stageName } });
        await history(tx, { ticketId: ticket.id, action: "VENCIMIENTO", description: `La etapa «${task.stageName}» venció${manager ? " y se escaló al responsable superior" : ""}` });
      });
      escalations++;
    }
  }
  await db.update(correctiveActions).set({ status: "VENCIDA" }).where(and(inArray(correctiveActions.status, ["PENDIENTE", "EN_CURSO"]), lt(correctiveActions.dueDate, sql`current_date`)));
  const mail = await processEmailQueue(db);
  return { reminders, escalations, ...mail };
}
export { isNull };
