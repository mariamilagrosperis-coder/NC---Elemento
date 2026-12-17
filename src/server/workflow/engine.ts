/**
 * Motor de workflows: interpreta la definición versionada del circuito de cada ticket y ejecuta
 * transiciones solo a través de acciones autorizadas. Todas las funciones reciben una transacción.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "../db";
import {
  tickets, tasks, approvals, workflowInstances, workflowVersions, responsibles, roles, users, userRoles,
  delegations, creditNoteReasons, companies, informationRequests, goodsReceipts, logisticsOperations,
  qualityCases, ticketItems, customers, ticketCreditNotes, ticketComments, integrationJobs,
} from "../db/schema";
import { getStage, isAuto, nextStage, stageActions } from "./definition";
import type { Outcome, StageDef, WorkflowContext, WorkflowDef } from "./types";
import { history, audit } from "../services/audit";
import { BusinessError, ForbiddenError } from "../services/errors";
import { notify, observerIds } from "../notifications/notify";
import { computeDue } from "../services/sla";
import type { CurrentUser } from "../auth/permissions";
import { todayAR } from "@/lib/format";
import { nextNumber } from "../services/numbering";

export type TicketRow = typeof tickets.$inferSelect;
type TaskRow = typeof tasks.$inferSelect;

export const STAGE_PERMISSION: Record<string, string | null> = {
  APROBACION: "approval.act", VALIDACION: "approval.act", LOGISTICA: "logistics.manage", RECEPCION: "reception.manage",
  FACTURACION: "billing.manage", REFACTURACION: "billing.manage", TAREA_MANUAL: null, SOLICITUD_INFO: null,
};

export async function lockTicket(tx: Tx, ticketId: string): Promise<TicketRow> {
  const [t] = await tx.select().from(tickets).where(eq(tickets.id, ticketId)).for("update");
  if (!t) throw new BusinessError("La solicitud no existe.");
  return t;
}

export async function loadDefinition(tx: Tx, versionId: string): Promise<WorkflowDef> {
  const [v] = await tx.select().from(workflowVersions).where(eq(workflowVersions.id, versionId));
  if (!v) throw new BusinessError("No se encontró la versión del circuito de la solicitud.");
  return v.definition as WorkflowDef;
}

export async function buildContext(tx: Tx, t: TicketRow, extra: Partial<WorkflowContext> = {}): Promise<WorkflowContext> {
  const [r] = await tx.select({ code: creditNoteReasons.code }).from(creditNoteReasons).where(eq(creditNoteReasons.id, t.reasonId));
  const [c] = await tx.select({ code: companies.code }).from(companies).where(eq(companies.id, t.companyId));
  return {
    withdrawal: t.withdrawal, requiresLogistics: t.requiresLogistics, scope: t.scope as "TOTAL" | "PARCIAL",
    priority: t.priority, estimatedAmount: Number(t.estimatedAmount ?? 0), reasonCode: r?.code ?? "", companyCode: c?.code ?? "",
    ...extra,
  };
}

/* ───────────── Asignación y autorización ───────────── */

async function resolveAssignee(tx: Tx, stage: StageDef, t: TicketRow) {
  if (stage.assignTo === "SOLICITANTE") return { assigneeId: t.requesterId, roleCode: null };
  if (stage.assignTo === "VENDEDOR") return { assigneeId: t.salespersonId, roleCode: "COMERCIAL" };
  if (stage.assignTo === "ANALISTA") return { assigneeId: t.analystId, roleCode: "ANALISTA_COMERCIAL" };
  if (!stage.responsibleKey) return { assigneeId: null, roleCode: null };
  const [r] = await tx.select({ userId: responsibles.userId, roleCode: roles.code, label: responsibles.label })
    .from(responsibles).leftJoin(roles, eq(roles.id, responsibles.roleId)).where(eq(responsibles.key, stage.responsibleKey));
  if (!r) throw new BusinessError(`El responsable «${stage.responsibleKey}» no está configurado. Contacte al administrador.`);
  if (r.userId) {
    const [u] = await tx.select({ active: users.isActive }).from(users).where(eq(users.id, r.userId));
    if (u?.active) return { assigneeId: r.userId, roleCode: r.roleCode };
  }
  if (!r.roleCode) throw new BusinessError(`El responsable «${r.label}» no tiene usuario ni rol asignado. La etapa no puede iniciarse.`);
  return { assigneeId: null, roleCode: r.roleCode };
}

export async function activeDelegateOf(tx: Tx, userId: string) {
  const today = todayAR();
  const [d] = await tx.select().from(delegations).where(and(eq(delegations.fromUserId, userId), eq(delegations.isActive, true),
    sql`${today}::date between ${delegations.startsAt} and ${delegations.endsAt}`));
  return d?.toUserId ?? null;
}

/** Determina si el usuario puede actuar sobre la tarea, y en nombre de quién. */
export async function authorizeTask(tx: Tx, user: CurrentUser, task: TaskRow): Promise<{ onBehalfOf: string | null }> {
  const perm = STAGE_PERMISSION[task.stageType];
  if (perm && !user.permissions.includes(perm)) throw new ForbiddenError("Su perfil no tiene permisos para esta etapa.");
  if (task.assigneeId === user.id) return { onBehalfOf: null };
  if (!task.assigneeId && task.roleCode && user.roles.includes(task.roleCode)) return { onBehalfOf: null };
  if (task.assigneeId) {
    const today = todayAR();
    const [d] = await tx.select().from(delegations).where(and(eq(delegations.fromUserId, task.assigneeId), eq(delegations.toUserId, user.id),
      eq(delegations.isActive, true), sql`${today}::date between ${delegations.startsAt} and ${delegations.endsAt}`));
    if (d) return { onBehalfOf: task.assigneeId };
  }
  throw new ForbiddenError("La tarea está asignada a otro responsable.");
}

async function roleUserIds(tx: Tx, roleCode: string) {
  const rows = await tx.select({ id: users.id }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId)).where(and(eq(roles.code, roleCode), eq(users.isActive, true)));
  return rows.map((r) => r.id);
}

/* ───────────── Ejecución ───────────── */

export async function startWorkflow(tx: Tx, t: TicketRow, workflowVersionId: string, actorId: string) {
  const [inst] = await tx.insert(workflowInstances).values({ ticketId: t.id, workflowVersionId }).returning();
  await tx.update(tickets).set({ workflowVersionId, status: "EN_PROCESO", updatedAt: new Date() }).where(eq(tickets.id, t.id));
  const def = await loadDefinition(tx, workflowVersionId);
  const total = await computeDue(tx, new Date(), { reasonId: t.reasonId, stageType: "TOTAL", priority: t.priority }, 80);
  await tx.update(tickets).set({ dueAt: total.dueAt }).where(eq(tickets.id, t.id));
  await enterStage(tx, t.id, inst.id, def, def.start, actorId, null);
}

/** Ingresa a una etapa. Los nodos automáticos se resuelven en cadena hasta llegar a una tarea humana o al cierre. */
export async function enterStage(tx: Tx, ticketId: string, instanceId: string, def: WorkflowDef, stageKey: string, actorId: string | null, fromStage: string | null) {
  let stage: StageDef | null = getStage(def, stageKey);
  let prev = fromStage;
  for (let guard = 0; stage && guard < 50; guard++) {
    const [t] = await tx.select().from(tickets).where(eq(tickets.id, ticketId));
    if (isAuto(stage)) {
      await history(tx, { ticketId, userId: actorId, action: "ETAPA_AUTOMATICA", description: `Etapa automática: ${stage.name}`, fromStage: prev, toStage: stage.key });
      if (stage.type === "CIERRE") { await closeTicket(tx, t, instanceId, actorId); return; }
      if (stage.type === "CALIDAD") await createQualityCase(tx, t, actorId);
      if (stage.type === "NOTIFICACION" && stage.notify) {
        const ids: (string | null)[] = [];
        if (stage.notify.to.includes("SOLICITANTE")) ids.push(t.requesterId);
        if (stage.notify.to.includes("VENDEDOR")) ids.push(t.salespersonId);
        if (stage.notify.to.includes("ANALISTA")) ids.push(t.analystId);
        if (stage.notify.to.includes("OBSERVADORES")) ids.push(...(await observerIds(tx, ticketId)));
        await notify(tx, { event: stage.notify.event, userIds: ids, ticket: t, vars: { stage: stage.name } });
      }
      if (stage.type === "INTEGRACION") {
        // Fase 1: se registra un trabajo de integración pendiente (no se generan documentos reales en SAP).
        await tx.insert(integrationJobs).values({ provider: "SAP_B1", operation: `WORKFLOW:${stage.key}`, idempotencyKey: `${ticketId}:${stage.key}:${Date.now()}`, ticketId, payload: { stage: stage.key } as any });
      }
      const ctx = await buildContext(tx, t);
      const next = nextStage(def, stage.key, "AUTO", ctx);
      if (!next) throw new BusinessError(`El circuito no define una salida para la etapa automática «${stage.name}».`);
      prev = stage.key;
      stage = next;
      continue;
    }
    // Etapa con intervención humana: se crea la tarea
    const { assigneeId, roleCode } = await resolveAssignee(tx, stage, t);
    const now = new Date();
    const due = await computeDue(tx, now, { reasonId: t.reasonId, stageKey: stage.key, stageType: stage.type, priority: t.priority }, stage.slaHours);
    const [task] = await tx.insert(tasks).values({
      ticketId, instanceId, stageKey: stage.key, stageName: stage.name, stageType: stage.type,
      responsibleKey: stage.responsibleKey ?? null, roleCode, assigneeId, dueAt: due.dueAt,
    }).returning();
    await tx.update(tickets).set({
      status: "EN_PROCESO", operationalStatus: stage.operationalStatus ?? "EN_REVISION", currentStageKey: stage.key, currentStageName: stage.name,
      currentAssigneeId: assigneeId, stageStartedAt: now, stageDueAt: due.dueAt, updatedAt: now, rowVersion: sql`${tickets.rowVersion} + 1`,
    }).where(eq(tickets.id, ticketId));
    if (stage.type === "LOGISTICA") {
      const [existing] = await tx.select({ id: logisticsOperations.id }).from(logisticsOperations).where(eq(logisticsOperations.ticketId, ticketId));
      if (!existing) await tx.insert(logisticsOperations).values({ ticketId, responsibleId: assigneeId, needsPickup: t.withdrawal });
    }
    await history(tx, { ticketId, userId: actorId, action: "CAMBIO_ETAPA", description: `Ingresó a la etapa «${stage.name}»`, fromStage: prev, toStage: stage.key, data: { taskId: task.id, assigneeId, roleCode } });
    const targets = assigneeId ? [assigneeId] : roleCode ? await roleUserIds(tx, roleCode) : [];
    if (assigneeId) { const del = await activeDelegateOf(tx, assigneeId); if (del) targets.push(del); }
    await notify(tx, { event: stage.type === "APROBACION" ? "APROBACION_SOLICITADA" : "TAREA_ASIGNADA", userIds: targets, ticket: t, actorId, vars: { stage: stage.name, customer: await customerName(tx, t.customerId) } });
    await notify(tx, { event: "CAMBIO_ESTADO", userIds: [t.requesterId, ...(await observerIds(tx, ticketId))].filter((x) => !targets.includes(x)), ticket: t, actorId, vars: { stage: stage.name } });
    return;
  }
}

async function customerName(tx: Tx, id: string) {
  const [c] = await tx.select({ n: customers.businessName }).from(customers).where(eq(customers.id, id));
  return c?.n ?? "";
}

async function closeTicket(tx: Tx, t: TicketRow, instanceId: string, actorId: string | null) {
  const now = new Date();
  await tx.update(tickets).set({ status: "COMPLETADA", operationalStatus: "COMPLETADA", currentStageKey: "CIERRE", currentStageName: "Cerrada", currentAssigneeId: null, closedAt: now, stageDueAt: null, updatedAt: now }).where(eq(tickets.id, t.id));
  await tx.update(workflowInstances).set({ status: "FINALIZADA", endedAt: now }).where(eq(workflowInstances.id, instanceId));
  await history(tx, { ticketId: t.id, userId: actorId, action: "CIERRE", description: "Solicitud completada" });
  await notify(tx, { event: "CERRADA", userIds: [t.requesterId, ...(await observerIds(tx, t.id))], ticket: t, actorId });
}

export async function currentOpenTask(tx: Tx, ticketId: string) {
  const [task] = await tx.select().from(tasks).where(and(eq(tasks.ticketId, ticketId), inArray(tasks.status, ["ABIERTA", "EN_ESPERA"]))).orderBy(desc(tasks.createdAt)).limit(1);
  return task ?? null;
}

/**
 * Completa la tarea actual con un resultado y avanza el circuito.
 * Garantiza: la tarea debe estar ABIERTA y ser la etapa vigente (evita dobles ejecuciones).
 */
export async function completeTask(tx: Tx, user: CurrentUser, p: { ticketId: string; taskId: string; outcome: Outcome; comment?: string | null; finalRejection?: boolean }) {
  const t = await lockTicket(tx, p.ticketId);
  const [task] = await tx.select().from(tasks).where(and(eq(tasks.id, p.taskId), eq(tasks.ticketId, p.ticketId)));
  if (!task) throw new BusinessError("La tarea no existe.");
  if (task.status !== "ABIERTA") throw new BusinessError(task.status === "EN_ESPERA" ? "La etapa está a la espera de información del solicitante." : "Esta acción ya fue ejecutada por otro usuario o en otra pestaña.");
  if (t.status !== "EN_PROCESO" || t.currentStageKey !== task.stageKey) throw new BusinessError("La solicitud cambió de etapa. Actualice la pantalla.");
  const { onBehalfOf } = await authorizeTask(tx, user, task);
  const def = await loadDefinition(tx, t.workflowVersionId!);
  const stage = getStage(def, task.stageKey);

  const allowed: Record<string, Outcome[]> = {
    APROBACION: ["APROBADA", "RECHAZADA"], VALIDACION: ["VALIDADA", "RECHAZADA"], RECEPCION: ["RECEPCION_TOTAL", "RECEPCION_PARCIAL"],
    FACTURACION: ["NC_EMITIDA"],
  };
  if (!(allowed[stage.type] ?? ["COMPLETADA"]).includes(p.outcome)) throw new BusinessError("Acción no válida para esta etapa.");
  if (p.outcome === "RECHAZADA" && !p.comment?.trim()) throw new BusinessError("El rechazo requiere una justificación obligatoria.");

  const upd = await tx.update(tasks).set({ status: "COMPLETADA", outcome: p.outcome, completedAt: new Date(), completedBy: user.id })
    .where(and(eq(tasks.id, task.id), eq(tasks.status, "ABIERTA"))).returning({ id: tasks.id });
  if (!upd.length) throw new BusinessError("Esta acción ya fue ejecutada.");

  if (stage.type === "APROBACION" || stage.type === "VALIDACION") {
    await tx.insert(approvals).values({
      ticketId: t.id, taskId: task.id, stageKey: task.stageKey, approverId: user.id, onBehalfOfId: onBehalfOf,
      decision: p.outcome === "RECHAZADA" ? "RECHAZADA" : "APROBADA", comment: p.comment ?? null, isFinalRejection: p.outcome === "RECHAZADA",
    });
  }
  const label: Record<string, string> = { APROBADA: "aprobó", VALIDADA: "validó", RECHAZADA: "rechazó", COMPLETADA: "completó", RECEPCION_TOTAL: "confirmó la recepción total en", RECEPCION_PARCIAL: "confirmó una recepción PARCIAL en", NC_EMITIDA: "registró la NC y finalizó" };
  await history(tx, { ticketId: t.id, userId: user.id, action: `TAREA_${p.outcome}`, description: `${user.firstName} ${user.lastName} ${label[p.outcome] ?? p.outcome} la etapa «${stage.name}»${onBehalfOf ? " (por delegación)" : ""}${p.comment ? `: ${p.comment}` : ""}`, fromStage: stage.key, data: { taskId: task.id, onBehalfOf } });
  if (p.comment?.trim()) await tx.insert(ticketComments).values({ ticketId: t.id, authorId: user.id, kind: "DECISION", body: p.comment.trim() });

  const ctx = await buildContext(tx, t, { receptionPartial: p.outcome === "RECEPCION_PARCIAL" });
  if (p.outcome === "APROBADA") await notify(tx, { event: "APROBADA", userIds: [t.requesterId, ...(await observerIds(tx, t.id))], ticket: t, actorId: user.id, vars: { stage: stage.name } });

  const next = nextStage(def, stage.key, p.outcome, ctx);
  if (p.outcome === "RECHAZADA" && !next) {
    // Rechazo definitivo: queda identificado para que el solicitante proceda a cancelarlo (circuito actual).
    await tx.update(tickets).set({ status: "RECHAZADA", operationalStatus: "RECHAZADA", finalRejection: true, finalRejectionReason: p.comment ?? null,
      currentStageName: "Rechazada — pendiente de cancelación por el solicitante", currentAssigneeId: t.requesterId, stageDueAt: null, updatedAt: new Date() }).where(eq(tickets.id, t.id));
    await notify(tx, { event: "RECHAZADA", userIds: [t.requesterId, ...(await observerIds(tx, t.id))], ticket: t, actorId: user.id, vars: { comment: p.comment ?? "" } });
    return;
  }
  if (!next) throw new BusinessError(`El circuito no define cómo continuar luego de «${stage.name}» (${p.outcome}).`);
  await enterStage(tx, t.id, task.instanceId, def, next.key, user.id, stage.key);
}

/* ───────────── Solicitud de información ───────────── */

export async function requestInformation(tx: Tx, user: CurrentUser, p: { ticketId: string; taskId: string; question: string }) {
  if (!p.question?.trim()) throw new BusinessError("Indique qué información necesita.");
  const t = await lockTicket(tx, p.ticketId);
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, p.taskId));
  if (!task || task.status !== "ABIERTA" || t.currentStageKey !== task.stageKey) throw new BusinessError("La etapa ya no está pendiente.");
  await authorizeTask(tx, user, task);
  const def = await loadDefinition(tx, t.workflowVersionId!);
  if (getStage(def, task.stageKey).allowInfoRequest === false) throw new BusinessError("Esta etapa no admite solicitudes de información.");
  const now = new Date();
  await tx.update(tasks).set({ status: "EN_ESPERA", waitStartedAt: now }).where(eq(tasks.id, task.id));
  const [ir] = await tx.insert(informationRequests).values({ ticketId: t.id, taskId: task.id, requestedBy: user.id, requestedTo: t.requesterId, question: p.question.trim() }).returning();
  await tx.update(tickets).set({ status: "PENDIENTE_INFORMACION", operationalStatus: "PENDIENTE_INFORMACION", currentAssigneeId: t.requesterId, updatedAt: now }).where(eq(tickets.id, t.id));
  await tx.insert(ticketComments).values({ ticketId: t.id, authorId: user.id, kind: "SOLICITUD_INFO", body: p.question.trim() });
  await history(tx, { ticketId: t.id, userId: user.id, action: "INFO_SOLICITADA", description: `Se solicitó información al solicitante en la etapa «${task.stageName}»`, data: { requestId: ir.id } });
  await notify(tx, { event: "INFO_SOLICITADA", userIds: [t.requesterId], ticket: t, actorId: user.id, vars: { comment: p.question.trim() } });
  return ir;
}

/**
 * El solicitante responde. Si modificó datos relevantes y había aprobaciones marcadas «reapproveOnChange»,
 * se invalidan y el ticket vuelve a la primera aprobación afectada. Si no, regresa a la etapa que pidió la información.
 */
export async function respondInformation(tx: Tx, user: CurrentUser, p: { requestId: string; response: string; relevantChanges?: string[] }) {
  if (!p.response?.trim()) throw new BusinessError("Complete la respuesta.");
  const [ir] = await tx.select().from(informationRequests).where(eq(informationRequests.id, p.requestId));
  if (!ir || ir.status !== "PENDIENTE") throw new BusinessError("La solicitud de información ya fue respondida.");
  if (ir.requestedTo !== user.id) throw new ForbiddenError("Solo el solicitante puede responder esta consulta.");
  const t = await lockTicket(tx, ir.ticketId);
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, ir.taskId));
  const now = new Date();
  const waited = task.waitStartedAt ? now.getTime() - task.waitStartedAt.getTime() : 0;
  await tx.update(informationRequests).set({ status: "RESPONDIDA", response: p.response.trim(), respondedBy: user.id, respondedAt: now }).where(eq(informationRequests.id, ir.id));
  await tx.insert(ticketComments).values({ ticketId: t.id, authorId: user.id, kind: "RESPUESTA_INFO", body: p.response.trim() });
  await tx.update(tickets).set({ infoWaitMs: sql`${tickets.infoWaitMs} + ${waited}` }).where(eq(tickets.id, t.id));
  await history(tx, { ticketId: t.id, userId: user.id, action: "INFO_RESPONDIDA", description: "El solicitante respondió la solicitud de información", data: { requestId: ir.id, waitedMs: waited, changes: p.relevantChanges } });

  const def = await loadDefinition(tx, t.workflowVersionId!);
  const invalidatedStage = p.relevantChanges?.length ? await invalidateApprovals(tx, t, def, user.id, p.relevantChanges) : null;
  if (invalidatedStage) {
    await tx.update(tasks).set({ status: "CANCELADA", outcome: "REAPROBACION", waitMs: task.waitMs + waited, waitStartedAt: null, completedAt: now }).where(eq(tasks.id, task.id));
    await enterStage(tx, t.id, task.instanceId, def, invalidatedStage, user.id, task.stageKey);
  } else {
    await tx.update(tasks).set({ status: "ABIERTA", waitMs: task.waitMs + waited, waitStartedAt: null,
      dueAt: task.dueAt ? new Date(task.dueAt.getTime() + waited) : null }).where(eq(tasks.id, task.id));
    const stage = getStage(def, task.stageKey);
    await tx.update(tickets).set({ status: "EN_PROCESO", operationalStatus: stage.operationalStatus ?? "EN_REVISION", currentAssigneeId: task.assigneeId,
      stageDueAt: task.dueAt ? new Date(task.dueAt.getTime() + waited) : null, updatedAt: now }).where(eq(tickets.id, t.id));
  }
  await notify(tx, { event: "INFO_RESPONDIDA", userIds: [ir.requestedBy], ticket: t, actorId: user.id });
}

/** Invalida aprobaciones previas afectadas por cambios. Devuelve la etapa a la que debe volver el ticket. */
export async function invalidateApprovals(tx: Tx, t: TicketRow, def: WorkflowDef, userId: string, changes: string[]) {
  const valid = await tx.select().from(approvals).where(and(eq(approvals.ticketId, t.id), eq(approvals.invalidated, false), eq(approvals.decision, "APROBADA"))).orderBy(asc(approvals.createdAt));
  const affected = valid.filter((a) => def.stages.find((s) => s.key === a.stageKey)?.reapproveOnChange);
  if (!affected.length) return null;
  await tx.update(approvals).set({ invalidated: true, invalidatedAt: new Date(), invalidatedReason: `Modificación de: ${changes.join(", ")}` })
    .where(inArray(approvals.id, affected.map((a) => a.id)));
  await history(tx, { ticketId: t.id, userId, action: "APROBACIONES_INVALIDADAS", description: `Se invalidaron ${affected.length} aprobación(es) por modificación de datos relevantes (${changes.join(", ")}). Deben repetirse.` });
  return affected[0].stageKey;
}

/* ───────────── Condiciones para emitir la NC ───────────── */

export type BillingBlocker = { kind: "APROBACION" | "LOGISTICA" | "INFORMACION" | "ETAPA"; message: string };

export async function billingBlockers(tx: Tx, t: TicketRow): Promise<BillingBlocker[]> {
  const out: BillingBlocker[] = [];
  if (!t.workflowVersionId) return [{ kind: "ETAPA", message: "La solicitud no inició su circuito." }];
  const def = await loadDefinition(tx, t.workflowVersionId);
  const stage = t.currentStageKey ? def.stages.find((s) => s.key === t.currentStageKey) : undefined;
  if (stage?.type !== "FACTURACION") out.push({ kind: "ETAPA", message: "La solicitud no se encuentra en la etapa de facturación." });
  const pendingInfo = await tx.select({ id: informationRequests.id }).from(informationRequests).where(and(eq(informationRequests.ticketId, t.id), eq(informationRequests.status, "PENDIENTE")));
  if (pendingInfo.length) out.push({ kind: "INFORMACION", message: "Hay solicitudes de información sin responder." });

  if (def.billingRequires?.approvals !== false) {
    const approvalStages = def.stages.filter((s) => s.type === "APROBACION" || s.type === "VALIDACION").map((s) => s.key);
    const entered = await tx.selectDistinct({ k: tasks.stageKey }).from(tasks).where(and(eq(tasks.ticketId, t.id), inArray(tasks.stageKey, approvalStages.length ? approvalStages : ["-"])));
    if (approvalStages.length && !entered.length && def.stages.some((s) => s.type === "APROBACION")) out.push({ kind: "APROBACION", message: "No se registran las aprobaciones requeridas." });
    for (const { k } of entered) {
      const [last] = await tx.select().from(approvals).where(and(eq(approvals.ticketId, t.id), eq(approvals.stageKey, k))).orderBy(desc(approvals.createdAt)).limit(1);
      if (!last || last.decision !== "APROBADA" || last.invalidated)
        out.push({ kind: "APROBACION", message: `Falta la aprobación vigente de «${def.stages.find((s) => s.key === k)?.name ?? k}».` });
    }
  }
  const receptionEntered = await tx.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.ticketId, t.id), eq(tasks.stageType, "RECEPCION")));
  if (def.billingRequires?.reception || receptionEntered.length) {
    const [rec] = await tx.select().from(goodsReceipts).where(eq(goodsReceipts.ticketId, t.id)).orderBy(desc(goodsReceipts.receivedAt)).limit(1);
    if (!rec) out.push({ kind: "LOGISTICA", message: "El circuito exige la recepción de mercadería y aún no fue confirmada." });
    else if (rec.isPartial) {
      const [rev] = await tx.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.ticketId, t.id), eq(tasks.status, "COMPLETADA"),
        sql`${tasks.createdAt} >= ${rec.receivedAt}`, sql`${tasks.stageType} not in ('FACTURACION','RECEPCION')`));
      if (!rev) out.push({ kind: "LOGISTICA", message: "La recepción fue parcial y no se completó la revisión correspondiente." });
    }
  }
  return out;
}

/* ───────────── Calidad ───────────── */

async function createQualityCase(tx: Tx, t: TicketRow, actorId: string | null) {
  const [exists] = await tx.select({ id: qualityCases.id }).from(qualityCases).where(eq(qualityCases.ticketId, t.id));
  if (exists) return;
  const items = await tx.select().from(ticketItems).where(eq(ticketItems.ticketId, t.id));
  const sum = (k: "qtyClaimed" | "qtyReceived") => items.reduce((a, i) => a + Number(i[k] ?? 0), 0);
  const number = await nextNumber(tx, "CAL", new Date().getFullYear(), 4);
  const [qc] = await tx.insert(qualityCases).values({
    number, ticketId: t.id, customerId: t.customerId, productCodes: items.map((i) => i.productCode).join(", "),
    description: t.description, batch: items.map((i) => i.batch).filter(Boolean).join(", ") || null,
    qtyClaimed: String(sum("qtyClaimed")), qtyReceived: String(sum("qtyReceived")),
  }).returning();
  await history(tx, { ticketId: t.id, userId: actorId, action: "CASO_CALIDAD", description: `Se generó el caso de Control de Calidad ${number}`, data: { qualityCaseId: qc.id } });
  await notify(tx, { event: "TAREA_ASIGNADA", userIds: await roleUserIds(tx, "CALIDAD"), ticket: t, vars: { stage: `Caso de Calidad ${number}` } });
}

/** Acciones disponibles para el usuario sobre la tarea vigente (para la interfaz). */
export async function availableActions(tx: Tx, user: CurrentUser, t: TicketRow) {
  const task = await currentOpenTask(tx, t.id);
  if (!task || task.status !== "ABIERTA" || !t.workflowVersionId) return { task, actions: [] as string[], onBehalfOf: null as string | null };
  try {
    const { onBehalfOf } = await authorizeTask(tx, user, task);
    const def = await loadDefinition(tx, t.workflowVersionId);
    return { task, actions: stageActions(getStage(def, task.stageKey)), onBehalfOf };
  } catch {
    return { task, actions: [] as string[], onBehalfOf: null };
  }
}

export async function reassignTask(tx: Tx, user: CurrentUser, p: { taskId: string; toUserId: string; reason: string }) {
  if (!user.permissions.includes("task.reassign")) throw new ForbiddenError();
  if (!p.reason?.trim()) throw new BusinessError("Indique el motivo de la reasignación.");
  const [task] = await tx.select().from(tasks).where(eq(tasks.id, p.taskId));
  if (!task || !["ABIERTA", "EN_ESPERA"].includes(task.status)) throw new BusinessError("La tarea no está pendiente.");
  const t = await lockTicket(tx, task.ticketId);
  await tx.update(tasks).set({ assigneeId: p.toUserId }).where(eq(tasks.id, task.id));
  if (task.status === "ABIERTA") await tx.update(tickets).set({ currentAssigneeId: p.toUserId }).where(eq(tickets.id, t.id));
  await history(tx, { ticketId: t.id, userId: user.id, action: "REASIGNACION", description: `Tarea «${task.stageName}» reasignada. Motivo: ${p.reason}`, data: { from: task.assigneeId, to: p.toUserId } });
  await audit(tx, { userId: user.id, action: "TASK_REASSIGN", entity: "tasks", entityId: task.id, oldValue: { assigneeId: task.assigneeId }, newValue: { assigneeId: p.toUserId }, justification: p.reason });
  await notify(tx, { event: "TAREA_ASIGNADA", userIds: [p.toUserId], ticket: t, actorId: user.id, vars: { stage: task.stageName } });
}

export async function ticketHasCreditNotes(tx: Tx, ticketId: string) {
  const r = await tx.select().from(ticketCreditNotes).where(eq(ticketCreditNotes.ticketId, ticketId));
  return r.length > 0;
}
