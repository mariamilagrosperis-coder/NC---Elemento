import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { notifications, notificationQueue, notificationTemplates, users, ticketObservers } from "../db/schema";
import { NOTIFICATION_TEMPLATES } from "../seed/catalog";
import { getMailer } from "./mailer";

export async function enqueueEmail(tx: Tx, to: string, subject: string, body: string) {
  await tx.insert(notificationQueue).values({ toAddress: to, subject, body });
}

function render(tpl: string, vars: Record<string, string | undefined>) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}

export type NotifyInput = {
  event: string;
  userIds: (string | null | undefined)[];
  ticket?: { id: string; number: string };
  actorId?: string | null;
  vars?: Record<string, string | undefined>;
  includeActor?: boolean;
};

/** Notificación interna + correo (encolado con reintentos). */
export async function notify(tx: Tx, n: NotifyInput) {
  const ids = [...new Set(n.userIds.filter(Boolean) as string[])].filter((id) => n.includeActor || id !== n.actorId);
  if (!ids.length) return;
  const [tpl] = await tx.select().from(notificationTemplates).where(eq(notificationTemplates.event, n.event));
  const fallback = NOTIFICATION_TEMPLATES.find((t) => t[0] === n.event);
  const subjectTpl = tpl?.subject ?? fallback?.[1] ?? n.event;
  const bodyTpl = tpl?.body ?? fallback?.[2] ?? "";
  const vars = { number: n.ticket?.number, ...n.vars };
  const title = render(subjectTpl, vars);
  const body = render(bodyTpl, vars);
  const link = n.ticket ? `/solicitudes/${n.ticket.id}` : undefined;
  const recipients = await tx.select({ id: users.id, email: users.email, isActive: users.isActive }).from(users).where(inArray(users.id, ids));
  for (const r of recipients.filter((x) => x.isActive)) {
    if (tpl?.inAppEnabled !== false)
      await tx.insert(notifications).values({ userId: r.id, ticketId: n.ticket?.id, event: n.event, title, body, link });
    if (tpl?.emailEnabled !== false) {
      const subject = n.ticket ? `[Elemento | ${n.ticket.number}] ${title}` : `[Elemento] ${title}`;
      const url = link ? `${process.env.APP_URL ?? "http://localhost:3000"}${link}` : "";
      await enqueueEmail(tx, r.email, subject, `${body}\n\n${url ? `Ver solicitud: ${url}\n\n` : ""}— ELEMENTO | Gestión de Notas de Crédito`);
    }
  }
}

export async function observerIds(tx: Tx, ticketId: string) {
  const rows = await tx.select({ userId: ticketObservers.userId }).from(ticketObservers).where(eq(ticketObservers.ticketId, ticketId));
  return rows.map((r) => r.userId);
}

/** Procesa la cola de correo con reintentos exponenciales (máx. 6 intentos). */
export async function processEmailQueue(tx: Tx, limit = 50) {
  const due = await tx.select().from(notificationQueue)
    .where(and(inArray(notificationQueue.status, ["PENDIENTE", "ERROR"]), lte(notificationQueue.nextAttemptAt, new Date()), sql`${notificationQueue.attempts} < 6`))
    .limit(limit);
  const mailer = getMailer();
  let sent = 0, failed = 0;
  for (const m of due) {
    // Reserva optimista para evitar envíos duplicados si dos procesos corren a la vez
    const claimed = await tx.update(notificationQueue).set({ attempts: m.attempts + 1, nextAttemptAt: new Date(Date.now() + 10 * 60_000) })
      .where(and(eq(notificationQueue.id, m.id), eq(notificationQueue.attempts, m.attempts))).returning({ id: notificationQueue.id });
    if (!claimed.length) continue;
    try {
      await mailer.send(m.toAddress, m.subject, m.body);
      await tx.update(notificationQueue).set({ status: "ENVIADO", sentAt: new Date(), lastError: null }).where(eq(notificationQueue.id, m.id));
      sent++;
    } catch (e) {
      const attempts = m.attempts + 1;
      await tx.update(notificationQueue).set({
        status: attempts >= 6 ? "DESCARTADO" : "ERROR", lastError: String((e as Error).message).slice(0, 500),
        nextAttemptAt: new Date(Date.now() + Math.min(2 ** attempts, 120) * 60_000),
      }).where(eq(notificationQueue.id, m.id));
      failed++;
    }
  }
  return { sent, failed };
}
