/** Administración de circuitos: borradores, publicación de versiones, duplicado y simulación. */
import { and, desc, eq, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { workflows, workflowVersions, workflowStages, workflowTransitions, workflowRules, responsibles } from "../db/schema";
import { validateDefinition, simulate } from "../workflow/definition";
import type { WorkflowDef, WorkflowContext, Outcome } from "../workflow/types";
import { BusinessError, ForbiddenError } from "./errors";
import { audit } from "./audit";
import { can, type CurrentUser } from "../auth/permissions";

async function checkResponsibles(tx: Tx, def: WorkflowDef) {
  const keys = (await tx.select({ k: responsibles.key }).from(responsibles)).map((r) => r.k);
  return def.stages.filter((s) => s.responsibleKey && !keys.includes(s.responsibleKey)).map((s) => `La etapa «${s.name}» usa un responsable inexistente: ${s.responsibleKey}`);
}

/** Publica una versión: la anterior publicada pasa a ARCHIVADA. Los tickets en curso conservan su versión. */
export async function publishVersion(tx: Tx, user: CurrentUser | null, versionId: string) {
  if (user && !can(user, "workflow.publish")) throw new ForbiddenError();
  const [v] = await tx.select().from(workflowVersions).where(eq(workflowVersions.id, versionId)).for("update");
  if (!v) throw new BusinessError("Versión inexistente.");
  if (v.status !== "BORRADOR") throw new BusinessError("Solo se pueden publicar versiones en borrador.");
  const def = v.definition as WorkflowDef;
  const errors = [...validateDefinition(def), ...(await checkResponsibles(tx, def))];
  if (errors.length) throw new BusinessError(`El circuito tiene errores:\n• ${errors.join("\n• ")}`, "VALIDATION", errors);
  await tx.update(workflowVersions).set({ status: "ARCHIVADA" }).where(and(eq(workflowVersions.workflowId, v.workflowId), eq(workflowVersions.status, "PUBLICADA")));
  await tx.update(workflowVersions).set({ status: "PUBLICADA", publishedAt: new Date(), publishedBy: user?.id ?? null }).where(eq(workflowVersions.id, v.id));
  // Proyección relacional (consultas de reportes)
  await tx.insert(workflowStages).values(def.stages.map((s, i) => ({ workflowVersionId: v.id, key: s.key, name: s.name, type: s.type, orderIndex: i, responsibleKey: s.responsibleKey ?? null, slaHours: s.slaHours ?? null })));
  if (def.transitions.length) await tx.insert(workflowTransitions).values(def.transitions.map((t, i) => ({ workflowVersionId: v.id, fromKey: t.from, action: t.on, toKey: t.to, condition: (t.when ?? null) as any, priority: i })));
  if (def.billingRequires) await tx.insert(workflowRules).values({ workflowVersionId: v.id, kind: "BILLING_REQUIRES", config: def.billingRequires as any });
  if (user) await audit(tx, { userId: user.id, action: "WORKFLOW_PUBLISH", entity: "workflow_versions", entityId: v.id, newValue: { workflowId: v.workflowId, version: v.version } });
}

export async function createDraft(tx: Tx, user: CurrentUser, workflowId: string) {
  if (!can(user, "workflow.design")) throw new ForbiddenError();
  const [draft] = await tx.select().from(workflowVersions).where(and(eq(workflowVersions.workflowId, workflowId), eq(workflowVersions.status, "BORRADOR")));
  if (draft) return draft;
  const [latest] = await tx.select().from(workflowVersions).where(eq(workflowVersions.workflowId, workflowId)).orderBy(desc(workflowVersions.version)).limit(1);
  const [v] = await tx.insert(workflowVersions).values({ workflowId, version: (latest?.version ?? 0) + 1, definition: latest?.definition ?? { start: "INICIO", stages: [], transitions: [] }, createdBy: user.id, notes: "Borrador" }).returning();
  await audit(tx, { userId: user.id, action: "WORKFLOW_DRAFT", entity: "workflow_versions", entityId: v.id });
  return v;
}

export async function saveDraft(tx: Tx, user: CurrentUser, versionId: string, definition: WorkflowDef, notes?: string) {
  if (!can(user, "workflow.design")) throw new ForbiddenError();
  const [v] = await tx.select().from(workflowVersions).where(eq(workflowVersions.id, versionId));
  if (!v || v.status !== "BORRADOR") throw new BusinessError("Solo se pueden editar borradores. Las versiones publicadas son inmutables.");
  await tx.update(workflowVersions).set({ definition: definition as any, notes: notes ?? v.notes }).where(eq(workflowVersions.id, versionId));
  await audit(tx, { userId: user.id, action: "WORKFLOW_SAVE", entity: "workflow_versions", entityId: versionId, oldValue: v.definition, newValue: definition });
  return validateDefinition(definition).concat(await checkResponsibles(tx, definition));
}

export async function duplicateWorkflow(tx: Tx, user: CurrentUser, workflowId: string, code: string, name: string) {
  if (!can(user, "workflow.design")) throw new ForbiddenError();
  if (!/^[A-Z0-9_]{3,60}$/.test(code)) throw new BusinessError("Código inválido (MAYÚSCULAS, números y guiones bajos).");
  const [src] = await tx.select().from(workflowVersions).where(eq(workflowVersions.workflowId, workflowId)).orderBy(desc(workflowVersions.version)).limit(1);
  const [w] = await tx.insert(workflows).values({ code, name }).returning();
  await tx.insert(workflowVersions).values({ workflowId: w.id, version: 1, definition: src.definition, createdBy: user.id, notes: "Duplicado" });
  await audit(tx, { userId: user.id, action: "WORKFLOW_DUPLICATE", entity: "workflows", entityId: w.id, newValue: { from: workflowId, code } });
  return w;
}

export function runSimulation(def: WorkflowDef, ctx: Partial<WorkflowContext>, overrides: Record<string, Outcome> = {}) {
  const errors = validateDefinition(def);
  if (errors.length) return { errors, steps: [] };
  const full: WorkflowContext = { withdrawal: false, requiresLogistics: false, scope: "TOTAL", priority: "MEDIA", estimatedAmount: 0, reasonCode: "", companyCode: "STS", ...ctx };
  return { errors: [], steps: simulate(def, full, overrides).map((s) => ({ key: s.stage.key, name: s.stage.name, type: s.stage.type, outcome: s.outcome, responsibleKey: s.stage.responsibleKey })) };
}
export { sql };
