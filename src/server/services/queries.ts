/** Consultas de lectura: listados, bandejas, indicadores y reportes. Siempre aplican la visibilidad del usuario. */
import { aliasedTable, and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import * as s from "../db/schema";
import { ticketVisibility, can, type CurrentUser } from "../auth/permissions";

export type TicketFilters = {
  q?: string; status?: string; reasonId?: string; companyId?: string; customerId?: string; departmentId?: string; assigneeId?: string;
  from?: string; to?: string; scope?: "mine" | "all"; stageType?: string; overdue?: string; page?: number; pageSize?: number; sort?: string; historical?: string;
};

const assignee = aliasedTable(s.users, "assignee");
const salesperson = aliasedTable(s.users, "salesperson");

export function filterConditions(u: CurrentUser, f: TicketFilters): SQL[] {
  const c: SQL[] = [];
  const vis = ticketVisibility(u);
  if (vis) c.push(vis);
  if (f.scope === "mine") c.push(eq(s.tickets.requesterId, u.id));
  if (f.q) {
    const q = `%${f.q.trim()}%`;
    const n = Number(f.q.replace(/\D/g, ""));
    c.push(or(ilike(s.tickets.number, q), ilike(s.customers.businessName, q), ilike(s.customers.code, q), ilike(s.tickets.description, q), ilike(s.tickets.legacyNumber, q),
      ...(n ? [eq(s.tickets.docNumber, n)] : []))!);
  }
  if (f.status === "ABIERTAS") c.push(inArray(s.tickets.status, ["EN_PROCESO", "PENDIENTE_INFORMACION", "RECHAZADA"]));
  else if (f.status) c.push(eq(s.tickets.status, f.status));
  if (f.reasonId) c.push(eq(s.tickets.reasonId, f.reasonId));
  if (f.companyId) c.push(eq(s.tickets.companyId, f.companyId));
  if (f.customerId) c.push(eq(s.tickets.customerId, f.customerId));
  if (f.departmentId) c.push(eq(s.tickets.requesterDepartmentId, f.departmentId));
  if (f.assigneeId) c.push(eq(s.tickets.currentAssigneeId, f.assigneeId));
  if (f.from) c.push(gte(s.tickets.createdAt, new Date(f.from + "T00:00:00-03:00")));
  if (f.to) c.push(lte(s.tickets.createdAt, new Date(f.to + "T23:59:59-03:00")));
  if (f.overdue === "1") c.push(sql`${s.tickets.stageDueAt} < now() and ${s.tickets.status} in ('EN_PROCESO')`);
  if (f.historical === "0") c.push(eq(s.tickets.isHistorical, false));
  return c;
}

const ticketCols = {
  id: s.tickets.id, number: s.tickets.number, status: s.tickets.status, operationalStatus: s.tickets.operationalStatus, createdAt: s.tickets.createdAt,
  currentStageName: s.tickets.currentStageName, stageStartedAt: s.tickets.stageStartedAt, stageDueAt: s.tickets.stageDueAt, priority: s.tickets.priority,
  estimatedAmount: s.tickets.estimatedAmount, currency: s.tickets.currency, docType: s.tickets.docType, docLetter: s.tickets.docLetter, docPointOfSale: s.tickets.docPointOfSale,
  docNumber: s.tickets.docNumber, isHistorical: s.tickets.isHistorical, closedAt: s.tickets.closedAt, legacyNumber: s.tickets.legacyNumber,
  customerName: s.customers.businessName, customerCode: s.customers.code, reasonCode: s.creditNoteReasons.code, reasonName: s.creditNoteReasons.name,
  companyCode: s.companies.code, assigneeFirst: assignee.firstName, assigneeLast: assignee.lastName, requesterName: sql<string>`(select ru.first_name || ' ' || ru.last_name from users ru where ru.id = ${s.tickets.requesterId})`,
  currentStageKey: s.tickets.currentStageKey,
};

function baseQuery() {
  return db.select(ticketCols).from(s.tickets)
    .innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .innerJoin(s.creditNoteReasons, eq(s.creditNoteReasons.id, s.tickets.reasonId))
    .innerJoin(s.companies, eq(s.companies.id, s.tickets.companyId))
    .leftJoin(assignee, eq(assignee.id, s.tickets.currentAssigneeId));
}
export type TicketListRow = Awaited<ReturnType<typeof listTickets>>["rows"][number];

export async function listTickets(u: CurrentUser, f: TicketFilters) {
  const page = Math.max(1, Number(f.page ?? 1)); const size = Math.min(200, Number(f.pageSize ?? 25));
  const where = and(...filterConditions(u, f));
  const orderBy = f.sort === "antiguedad" ? asc(s.tickets.createdAt) : f.sort === "vencimiento" ? asc(s.tickets.stageDueAt) : desc(s.tickets.createdAt);
  const rows = await baseQuery().where(where).orderBy(orderBy).limit(size).offset((page - 1) * size);
  const [{ n }] = await db.select({ n: count() }).from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId)).where(where);
  return { rows, total: Number(n), page, size };
}

/** Acciones pendientes del usuario: tareas asignadas (o a su rol / por delegación) + solicitudes de información + rechazos a cancelar. */
export async function myPendingActions(u: CurrentUser, stageTypes?: string[]) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const delegators = (await db.select({ id: s.delegations.fromUserId }).from(s.delegations).where(and(eq(s.delegations.toUserId, u.id), eq(s.delegations.isActive, true),
    sql`${today}::date between ${s.delegations.startsAt} and ${s.delegations.endsAt}`))).map((d) => d.id);
  const roleCond = u.roles.length ? and(sql`${s.tasks.assigneeId} is null`, inArray(s.tasks.roleCode, u.roles)) : undefined;
  const taskRows = await db.select({ task: s.tasks, t: ticketCols }).from(s.tasks)
    .innerJoin(s.tickets, eq(s.tickets.id, s.tasks.ticketId))
    .innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .innerJoin(s.creditNoteReasons, eq(s.creditNoteReasons.id, s.tickets.reasonId))
    .innerJoin(s.companies, eq(s.companies.id, s.tickets.companyId))
    .leftJoin(assignee, eq(assignee.id, s.tickets.currentAssigneeId))
    .where(and(eq(s.tasks.status, "ABIERTA"), or(eq(s.tasks.assigneeId, u.id), roleCond, delegators.length ? inArray(s.tasks.assigneeId, delegators) : undefined),
      stageTypes?.length ? inArray(s.tasks.stageType, stageTypes) : undefined))
    .orderBy(asc(s.tasks.dueAt));
  const info = stageTypes ? [] : await baseQuery().innerJoin(s.informationRequests, eq(s.informationRequests.ticketId, s.tickets.id))
    .where(and(eq(s.informationRequests.requestedTo, u.id), eq(s.informationRequests.status, "PENDIENTE")));
  const rejected = stageTypes ? [] : await baseQuery().where(and(eq(s.tickets.requesterId, u.id), eq(s.tickets.status, "RECHAZADA")));
  return {
    tasks: taskRows.map((r) => ({ ...r.t, taskId: r.task.id, stageType: r.task.stageType, taskDueAt: r.task.dueAt, taskCreatedAt: r.task.createdAt, delegated: !!r.task.assigneeId && r.task.assigneeId !== u.id })),
    info, rejected,
  };
}

/* ───────────── Indicadores ───────────── */
export async function dashboardMetrics(u: CurrentUser, f: TicketFilters) {
  const where = and(...filterConditions(u, { ...f, historical: f.historical ?? "0" }));
  const fromTickets = () => db.select().from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId));
  const [k] = await db.select({
    total: count(),
    abiertas: sql<number>`count(*) filter (where ${s.tickets.status} in ('EN_PROCESO','PENDIENTE_INFORMACION','RECHAZADA'))`,
    enProceso: sql<number>`count(*) filter (where ${s.tickets.status} = 'EN_PROCESO')`,
    pendInfo: sql<number>`count(*) filter (where ${s.tickets.status} = 'PENDIENTE_INFORMACION')`,
    rechazadas: sql<number>`count(*) filter (where ${s.tickets.finalRejection})`,
    canceladas: sql<number>`count(*) filter (where ${s.tickets.status} = 'CANCELADA')`,
    completadas: sql<number>`count(*) filter (where ${s.tickets.status} = 'COMPLETADA')`,
    vencidas: sql<number>`count(*) filter (where ${s.tickets.status} = 'EN_PROCESO' and ${s.tickets.stageDueAt} < now())`,
    proximas: sql<number>`count(*) filter (where ${s.tickets.status} = 'EN_PROCESO' and ${s.tickets.stageDueAt} between now() and now() + interval '24 hours')`,
    avgResolutionDays: sql<number>`round(avg(extract(epoch from (${s.tickets.closedAt} - ${s.tickets.createdAt})) / 86400) filter (where ${s.tickets.status} = 'COMPLETADA')::numeric, 1)`,
    avgInfoWaitDays: sql<number>`round(avg(${s.tickets.infoWaitMs}) / 86400000.0, 2)`,
    importeSolicitado: sql<string>`coalesce(sum(${s.tickets.estimatedAmount}) filter (where ${s.tickets.status} <> 'BORRADOR'), 0)`,
    importePendiente: sql<string>`coalesce(sum(${s.tickets.estimatedAmount}) filter (where ${s.tickets.status} = 'EN_PROCESO' and not exists (select 1 from ticket_credit_notes tc where tc.ticket_id = ${s.tickets.id})), 0)`,
  }).from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId)).where(where);
  // Importe emitido: suma de NC DISTINTAS (sin duplicar por artículos ni por múltiples vínculos)
  const [em] = await db.select({ v: sql<string>`coalesce(sum(cn.amount), 0)` }).from(sql`(select distinct cn.id, cn.amount from credit_notes cn
      join ticket_credit_notes tc on tc.credit_note_id = cn.id join tickets on tickets.id = tc.ticket_id join customers on customers.id = tickets.customer_id where ${where ?? sql`true`}) cn`);
  const [aprob] = await db.select({ v: sql<string>`coalesce(sum(${s.tickets.estimatedAmount}), 0)` }).from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(where, sql`exists (select 1 from approvals a where a.ticket_id = ${s.tickets.id} and a.decision = 'APROBADA' and not a.invalidated)`));
  // SLA: tareas cerradas dentro del plazo
  const [sla] = await db.select({
    total: sql<number>`count(*)`, ok: sql<number>`count(*) filter (where ${s.tasks.completedAt} <= ${s.tasks.dueAt} + (${s.tasks.waitMs} || ' milliseconds')::interval)`,
  }).from(s.tasks).innerJoin(s.tickets, eq(s.tickets.id, s.tasks.ticketId)).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(where, eq(s.tasks.status, "COMPLETADA"), isNotNull(s.tasks.dueAt)));
  const [qty] = await db.select({ claimed: sql<string>`coalesce(sum(ti.qty_claimed),0)`, received: sql<string>`coalesce(sum(ti.qty_received),0)` })
    .from(sql`ticket_items ti join tickets on tickets.id = ti.ticket_id join customers on customers.id = tickets.customer_id`).where(where);

  const group = async (expr: SQL, label: SQL, joins: (q: any) => any = (q) => q, limit = 12) => {
    const q = db.select({ key: sql<string>`${expr}`, label: sql<string>`${label}`, n: count(), amount: sql<string>`coalesce(sum(${s.tickets.estimatedAmount}),0)` })
      .from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId));
    return joins(q).where(and(where, ne(s.tickets.status, "BORRADOR"))).groupBy(sql`1`, sql`2`).orderBy(desc(count())).limit(limit) as Promise<{ key: string; label: string; n: number; amount: string }[]>;
  };
  const byReason = await group(sql`${s.creditNoteReasons.id}`, sql`${s.creditNoteReasons.code} || ' ' || replace(${s.creditNoteReasons.name}, 'NC ', '')`, (q) => q.innerJoin(s.creditNoteReasons, eq(s.creditNoteReasons.id, s.tickets.reasonId)), 13);
  const byCustomer = await group(sql`${s.customers.id}`, sql`${s.customers.businessName}`);
  const byCompany = await group(sql`${s.companies.id}`, sql`${s.companies.code}`, (q) => q.innerJoin(s.companies, eq(s.companies.id, s.tickets.companyId)));
  const bySalesperson = await group(sql`coalesce(${s.tickets.salespersonId}::text,'-')`, sql`coalesce(${salesperson.firstName} || ' ' || ${salesperson.lastName}, 'Sin vendedor')`, (q) => q.leftJoin(salesperson, eq(salesperson.id, s.tickets.salespersonId)));
  const byDepartment = await group(sql`coalesce(${s.departments.id}::text,'-')`, sql`coalesce(${s.departments.name},'Sin sector')`, (q) => q.leftJoin(s.departments, eq(s.departments.id, s.tickets.requesterDepartmentId)));
  const byStatus = await group(sql`${s.tickets.status}`, sql`${s.tickets.status}`);
  const monthly = await db.select({ month: sql<string>`to_char(${s.tickets.createdAt} at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM')`, n: count(),
    amount: sql<string>`coalesce(sum(${s.tickets.estimatedAmount}),0)` }).from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(where, ne(s.tickets.status, "BORRADOR"))).groupBy(sql`1`).orderBy(sql`1`);
  const pendingByAssignee = await db.select({ key: sql<string>`coalesce(${assignee.id}::text, ${s.tasks.roleCode})`, label: sql<string>`coalesce(${assignee.firstName} || ' ' || ${assignee.lastName}, 'Rol: ' || ${s.tasks.roleCode})`, n: count() })
    .from(s.tasks).innerJoin(s.tickets, eq(s.tickets.id, s.tasks.ticketId)).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId)).leftJoin(assignee, eq(assignee.id, s.tasks.assigneeId))
    .where(and(where, inArray(s.tasks.status, ["ABIERTA", "EN_ESPERA"]))).groupBy(sql`1`, sql`2`).orderBy(desc(count()));
  // Cuellos de botella: duración promedio por etapa (horas corridas, descontando espera de información)
  const bottlenecks = await db.select({ stage: s.tasks.stageName, type: s.tasks.stageType, n: count(),
    avgHours: sql<number>`round(avg(extract(epoch from (coalesce(${s.tasks.completedAt}, now()) - ${s.tasks.createdAt})) / 3600 - ${s.tasks.waitMs} / 3600000.0)::numeric, 1)`,
    open: sql<number>`count(*) filter (where ${s.tasks.status} in ('ABIERTA','EN_ESPERA'))` })
    .from(s.tasks).innerJoin(s.tickets, eq(s.tickets.id, s.tasks.ticketId)).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(where, ne(s.tasks.status, "CANCELADA"))).groupBy(s.tasks.stageName, s.tasks.stageType).orderBy(desc(sql`4`));
  const aging = await db.select({ bucket: sql<string>`case when now() - ${s.tickets.createdAt} < interval '3 days' then '0-2 días' when now() - ${s.tickets.createdAt} < interval '8 days' then '3-7 días'
      when now() - ${s.tickets.createdAt} < interval '16 days' then '8-15 días' else 'Más de 15 días' end`, n: count() })
    .from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(where, inArray(s.tickets.status, ["EN_PROCESO", "PENDIENTE_INFORMACION", "RECHAZADA"]))).groupBy(sql`1`).orderBy(sql`min(${s.tickets.createdAt}) desc`);
  const recurrence = await db.select({ label: sql<string>`${s.customers.businessName} || ' — ' || ${s.creditNoteReasons.code}`, n: count() })
    .from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId)).innerJoin(s.creditNoteReasons, eq(s.creditNoteReasons.id, s.tickets.reasonId))
    .where(and(where, ne(s.tickets.status, "BORRADOR"), ne(s.tickets.status, "CANCELADA"))).groupBy(sql`1`).having(sql`count(*) > 1`).orderBy(desc(count())).limit(10);
  const byProduct = await db.select({ label: sql<string>`ti.product_code`, n: sql<number>`count(distinct ti.ticket_id)`, qty: sql<string>`sum(ti.qty_claimed)` })
    .from(sql`ticket_items ti join tickets on tickets.id = ti.ticket_id join customers on customers.id = tickets.customer_id`).where(and(where, ne(s.tickets.status, "BORRADOR")))
    .groupBy(sql`1`).orderBy(desc(sql`2`)).limit(10);
  const amountDiff = await db.select({ number: s.tickets.number, requested: s.tickets.estimatedAmount, issued: sql<string>`(select sum(cn.amount) from credit_notes cn join ticket_credit_notes tc on tc.credit_note_id = cn.id where tc.ticket_id = ${s.tickets.id})` })
    .from(s.tickets).innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId))
    .where(and(where, sql`exists (select 1 from ticket_credit_notes tc where tc.ticket_id = ${s.tickets.id})`)).limit(50);
  const [quality] = await db.select({ total: count(), open: sql<number>`count(*) filter (where ${s.qualityCases.status} <> 'CERRADO')`,
    overdueActions: sql<number>`(select count(*) from corrective_actions where status = 'VENCIDA')` }).from(s.qualityCases);
  const n = (v: unknown) => Number(v ?? 0);
  return {
    kpi: { ...Object.fromEntries(Object.entries(k).map(([a, b]) => [a, n(b)])), importeEmitido: n(em.v), importeAprobado: n(aprob.v),
      slaPct: n(sla.total) ? Math.round((n(sla.ok) / n(sla.total)) * 100) : null, qtyClaimed: n(qty.claimed), qtyReceived: n(qty.received) },
    byReason, byCustomer, byCompany, bySalesperson, byDepartment, byStatus, monthly, pendingByAssignee, bottlenecks, aging, recurrence, byProduct,
    amountDiff: amountDiff.filter((a) => Number(a.requested ?? 0) !== Number(a.issued ?? 0)),
    quality: { total: n(quality.total), open: n(quality.open), overdueActions: n(quality.overdueActions) },
  };
}

export const EXPORT_COLUMNS = [
  { header: "Ticket", key: "number", width: 18 }, { header: "Fecha", key: "createdAt" }, { header: "Estado", key: "status" }, { header: "Etapa actual", key: "currentStageName", width: 34 },
  { header: "Responsable", key: "assignee", width: 22 }, { header: "Motivo", key: "reason", width: 30 }, { header: "Sociedad", key: "companyCode", width: 10 },
  { header: "Código cliente", key: "customerCode" }, { header: "Cliente", key: "customerName", width: 32 }, { header: "Comprobante", key: "doc" },
  { header: "Prioridad", key: "priority", width: 10 }, { header: "Importe estimado", key: "estimatedAmount" }, { header: "Moneda", key: "currency", width: 8 },
  { header: "Solicitante", key: "requester", width: 22 }, { header: "Vencimiento etapa", key: "stageDueAt" }, { header: "Cierre", key: "closedAt" },
];
export async function exportRows(u: CurrentUser, f: TicketFilters) {
  const { rows } = await listTickets(u, { ...f, page: 1, pageSize: 200 });
  // para exportación se recorre el universo completo en páginas de 200
  const all = [...rows];
  for (let p = 2; all.length === (p - 1) * 200 && p < 200; p++) all.push(...(await listTickets(u, { ...f, page: p, pageSize: 200 })).rows);
  const fmt = (d?: Date | null) => (d ? new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short" }).format(d) : "");
  return all.map((r) => ({
    number: r.number, createdAt: fmt(r.createdAt), status: r.status, currentStageName: r.currentStageName, assignee: r.assigneeFirst ? `${r.assigneeFirst} ${r.assigneeLast}` : "",
    reason: `${r.reasonCode} ${r.reasonName}`, companyCode: r.companyCode, customerCode: r.customerCode, customerName: r.customerName,
    doc: r.docNumber ? `${r.docType ?? ""} ${r.docLetter ?? ""} ${r.docPointOfSale}-${r.docNumber}` : "", priority: r.priority,
    estimatedAmount: r.estimatedAmount ? Number(r.estimatedAmount) : null, currency: r.currency, requester: r.requesterName,
    stageDueAt: fmt(r.stageDueAt), closedAt: fmt(r.closedAt),
  }));
}
export { can };
