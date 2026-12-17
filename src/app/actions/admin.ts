"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import * as s from "@/server/db/schema";
import { run } from "./_util";
import { audit, diff } from "@/server/services/audit";
import { hashPassword } from "@/server/auth/core";
import { BusinessError, ForbiddenError } from "@/server/services/errors";
import { enqueueEmail } from "@/server/notifications/notify";
import { parseTabular } from "@/server/services/tabular";
import { previewImport, commitImport, IMPORTERS } from "@/server/services/imports";
import { can } from "@/server/auth/permissions";
import { createDraft, saveDraft, publishVersion, duplicateWorkflow, runSimulation } from "@/server/services/workflows-admin";
import type { WorkflowDef } from "@/server/workflow/types";
import { erp, runIntegrationJob } from "@/server/integrations/sap";
import type { SapCompany } from "@/server/integrations/sap/types";

const userSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,60}$/, "Usuario: 3 a 60 caracteres (letras, números, . _ -)"),
  email: z.string().trim().toLowerCase().email("Correo inválido"),
  firstName: z.string().trim().min(1), lastName: z.string().trim().min(1),
  departmentId: z.string().uuid().optional().or(z.literal("")), position: z.string().optional(), managerId: z.string().uuid().optional().or(z.literal("")),
  roles: z.array(z.string()).default([]),
});

export async function saveUserAction(id: string | null, raw: unknown) {
  const r = await run(async (tx, u) => {
    const d = userSchema.parse(raw);
    const roleRows = await tx.select().from(s.roles);
    if (d.roles.includes("ADMIN") && !can(u, "admin.roles")) throw new ForbiddenError("Solo un administrador de roles puede asignar el rol Administrador.");
    const vals = { username: d.username, email: d.email, firstName: d.firstName, lastName: d.lastName, departmentId: d.departmentId || null, position: d.position || null, managerId: d.managerId || null, updatedAt: new Date() };
    let userId = id;
    let tempPassword: string | null = null;
    if (id) {
      const [old] = await tx.select().from(s.users).where(eq(s.users.id, id));
      await tx.update(s.users).set(vals).where(eq(s.users.id, id));
      const df = diff(old as unknown as Record<string, unknown>, vals, Object.keys(vals).filter((k) => k !== "updatedAt"));
      await audit(tx, { userId: u.id, action: "USER_UPDATE", entity: "users", entityId: id, oldValue: df.before, newValue: df.after });
    } else {
      tempPassword = randomBytes(9).toString("base64url") + "7";
      const [created] = await tx.insert(s.users).values({ ...vals, passwordHash: await hashPassword(tempPassword), mustChangePassword: true }).returning();
      userId = created.id;
      await audit(tx, { userId: u.id, action: "USER_CREATE", entity: "users", entityId: userId, newValue: { ...vals } });
      await enqueueEmail(tx, d.email, "[Elemento | Notas de Crédito] Alta de usuario",
        `Hola ${d.firstName}:\n\nSe creó tu usuario «${d.username}» en ELEMENTO | Gestión de Notas de Crédito.\nContraseña temporal: ${tempPassword}\nDeberás cambiarla al ingresar.\n\n${process.env.APP_URL ?? ""}/login`);
    }
    const before = (await tx.select({ code: s.roles.code }).from(s.userRoles).innerJoin(s.roles, eq(s.roles.id, s.userRoles.roleId)).where(eq(s.userRoles.userId, userId!))).map((x) => x.code);
    await tx.delete(s.userRoles).where(eq(s.userRoles.userId, userId!));
    for (const code of d.roles) { const role = roleRows.find((x) => x.code === code); if (role) await tx.insert(s.userRoles).values({ userId: userId!, roleId: role.id }); }
    if (before.sort().join() !== [...d.roles].sort().join()) await audit(tx, { userId: u.id, action: "USER_ROLES", entity: "users", entityId: userId, oldValue: before, newValue: d.roles });
    return { id: userId, tempPassword };
  }, ["admin.users"]);
  revalidatePath("/admin/usuarios");
  return r;
}

export async function userStatusAction(id: string, op: "activar" | "desactivar" | "bloquear" | "desbloquear" | "reset") {
  const r = await run(async (tx, u) => {
    if (id === u.id && op !== "reset") throw new BusinessError("No puede cambiar el estado de su propio usuario.");
    const set: Partial<typeof s.users.$inferInsert> = { activar: { isActive: true }, desactivar: { isActive: false }, bloquear: { isLocked: true }, desbloquear: { isLocked: false, failedAttempts: 0, lockedUntil: null }, reset: {} }[op];
    let temp: string | null = null;
    if (op === "reset") { temp = randomBytes(9).toString("base64url") + "7"; set.passwordHash = await hashPassword(temp); set.mustChangePassword = true; }
    await tx.update(s.users).set({ ...set, updatedAt: new Date() }).where(eq(s.users.id, id));
    if (op === "desactivar" || op === "bloquear" || op === "reset") await tx.delete(s.sessions).where(eq(s.sessions.userId, id));
    await audit(tx, { userId: u.id, action: `USER_${op.toUpperCase()}`, entity: "users", entityId: id });
    return { tempPassword: temp };
  }, ["admin.users"]);
  revalidatePath("/admin/usuarios");
  return r;
}

export async function toggleRolePermissionAction(roleId: string, permissionId: string, on: boolean) {
  const r = await run(async (tx, u) => {
    if (on) await tx.insert(s.rolePermissions).values({ roleId, permissionId }).onConflictDoNothing();
    else await tx.delete(s.rolePermissions).where(and(eq(s.rolePermissions.roleId, roleId), eq(s.rolePermissions.permissionId, permissionId)));
    await audit(tx, { userId: u.id, action: on ? "ROLE_PERMISSION_ADD" : "ROLE_PERMISSION_REMOVE", entity: "roles", entityId: roleId, newValue: { permissionId } });
  }, ["admin.roles"]);
  revalidatePath("/admin/roles");
  return r;
}

export async function createRoleAction(code: string, name: string) {
  const r = await run(async (tx, u) => {
    if (!/^[A-Z_]{3,40}$/.test(code)) throw new BusinessError("Código de rol: MAYÚSCULAS y guiones bajos.");
    const [role] = await tx.insert(s.roles).values({ code, name }).returning();
    await audit(tx, { userId: u.id, action: "ROLE_CREATE", entity: "roles", entityId: role.id, newValue: { code, name } });
  }, ["admin.roles"]);
  revalidatePath("/admin/roles");
  return r;
}

/** Actualización genérica y auditada de tablas de configuración. */
const CONFIG_TABLES = {
  reasons: { table: s.creditNoteReasons, fields: ["name", "description", "usageHelp", "workflowId", "withdrawalRule", "requiresDocument", "requiresItemsWhenPartial", "requiredFields", "itemFields", "referenceWarehouse", "billingCondition", "autoObserverKinds", "isEnabled", "pendingNote"] },
  responsibles: { table: s.responsibles, fields: ["label", "referenceNote", "roleId", "userId"] },
  templates: { table: s.notificationTemplates, fields: ["subject", "body", "emailEnabled", "inAppEnabled"] },
  sla: { table: s.slaConfigurations, fields: ["name", "reasonId", "stageType", "stageKey", "priority", "departmentId", "businessHours", "warnPercent", "escalate", "isActive"] },
  companies: { table: s.companies, fields: ["name", "cuit", "sapCompanyDb", "isActive"] },
  departments: { table: s.departments, fields: ["name", "isActive"] },
  warehouses: { table: s.warehouses, fields: ["name", "isActive"] },
} as const;
export type ConfigKind = keyof typeof CONFIG_TABLES;

export async function saveConfigAction(kind: ConfigKind, id: string | null, raw: Record<string, unknown>) {
  const r = await run(async (tx, u) => {
    const cfg = CONFIG_TABLES[kind];
    const vals: Record<string, unknown> = {};
    for (const f of cfg.fields) if (f in raw) vals[f] = raw[f] === "" ? null : raw[f];
    if (kind === "reasons" && vals.isEnabled === true) {
      const [cur] = await tx.select().from(s.creditNoteReasons).where(eq(s.creditNoteReasons.id, id!));
      const wfId = (vals.workflowId as string) ?? cur.workflowId;
      const pub = await tx.select().from(s.workflowVersions).where(and(eq(s.workflowVersions.workflowId, wfId!), eq(s.workflowVersions.status, "PUBLICADA")));
      if (!pub.length) throw new BusinessError("No se puede habilitar el motivo: su circuito no tiene una versión publicada.");
    }
    if (kind === "sla" && (!(Number(vals.businessHours) > 0))) throw new BusinessError("Las horas hábiles deben ser mayores a cero.");
    const table = cfg.table as any;
    if (id) {
      const [old] = (await tx.select().from(table).where(eq(table.id, id))) as Record<string, unknown>[];
      await tx.update(table).set(vals).where(eq(table.id, id));
      const d = diff(old as Record<string, unknown>, vals, Object.keys(vals));
      await audit(tx, { userId: u.id, action: "CONFIG_UPDATE", entity: kind, entityId: id, oldValue: d.before, newValue: d.after });
    } else {
      const [row] = (await tx.insert(table).values(vals).returning()) as unknown as { id: string }[];
      await audit(tx, { userId: u.id, action: "CONFIG_CREATE", entity: kind, entityId: (row as { id: string }).id, newValue: vals });
    }
  }, ["admin.config"]);
  revalidatePath("/admin", "layout");
  return r;
}

export async function holidayAction(op: "add" | "remove", date: string, description?: string) {
  const r = await run(async (tx, u) => {
    if (op === "add") { if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !description) throw new BusinessError("Fecha y descripción obligatorias."); await tx.insert(s.holidays).values({ date, description }).onConflictDoNothing(); }
    else await tx.delete(s.holidays).where(eq(s.holidays.date, date));
    await audit(tx, { userId: u.id, action: op === "add" ? "HOLIDAY_ADD" : "HOLIDAY_REMOVE", entity: "holidays", entityId: date, newValue: { description } });
  }, ["admin.config"]);
  revalidatePath("/admin/calendario");
  return r;
}

export async function settingAction(key: string, value: unknown) {
  const r = await run(async (tx, u) => {
    await tx.insert(s.appSettings).values({ key, value: value as any }).onConflictDoUpdate({ target: s.appSettings.key, set: { value: value as any, updatedAt: new Date() } });
    await audit(tx, { userId: u.id, action: "SETTING_UPDATE", entity: "app_settings", entityId: key, newValue: value });
  }, ["admin.config"]);
  revalidatePath("/admin", "layout");
  return r;
}

export async function delegationAction(op: "create" | "deactivate", data: { id?: string; fromUserId?: string; toUserId?: string; startsAt?: string; endsAt?: string; reason?: string }) {
  const r = await run(async (tx, u) => {
    const isAdmin = can(u, "admin.users");
    if (op === "create") {
      const from = data.fromUserId || u.id;
      if (from !== u.id && !isAdmin) throw new ForbiddenError("Solo puede delegar sus propias aprobaciones.");
      if (!data.toUserId || data.toUserId === from) throw new BusinessError("Seleccione un delegado distinto del titular.");
      if (!data.startsAt || !data.endsAt || data.endsAt < data.startsAt) throw new BusinessError("Período inválido.");
      const [d] = await tx.insert(s.delegations).values({ fromUserId: from, toUserId: data.toUserId, startsAt: data.startsAt, endsAt: data.endsAt, reason: data.reason, createdBy: u.id }).returning();
      await audit(tx, { userId: u.id, action: "DELEGATION_CREATE", entity: "delegations", entityId: d.id, newValue: data });
    } else {
      const [d] = await tx.select().from(s.delegations).where(eq(s.delegations.id, data.id!));
      if (d.fromUserId !== u.id && !isAdmin) throw new ForbiddenError();
      await tx.update(s.delegations).set({ isActive: false }).where(eq(s.delegations.id, data.id!));
      await audit(tx, { userId: u.id, action: "DELEGATION_DEACTIVATE", entity: "delegations", entityId: data.id });
    }
  });
  revalidatePath("/perfil"); revalidatePath("/admin/delegaciones");
  return r;
}

export async function importAction(fd: FormData) {
  const kind = String(fd.get("kind"));
  const commit = fd.get("commit") === "1";
  const file = fd.get("file") as File;
  const perm = kind === "invgate" ? "admin.import" : ["comprobantes", "articulos", "almacenes"].includes(kind) ? "documents.manage" : "customers.manage";
  return run(async (tx, u) => {
    if (!IMPORTERS[kind]) throw new BusinessError("Tipo de importación desconocido.");
    if (!file || !file.size) throw new BusinessError("Seleccione un archivo CSV o XLSX.");
    if (file.size > 10 * 1024 * 1024) throw new BusinessError("Archivo demasiado grande (máx. 10 MB).");
    const rows = await parseTabular(Buffer.from(await file.arrayBuffer()), file.name);
    if (commit) return { committed: await commitImport(tx, kind, rows, u.id) };
    return { preview: (await previewImport(tx, kind, rows)).slice(0, 500), total: rows.length };
  }, [perm]);
}

/* ───────────── Circuitos ───────────── */
export async function wfDraftAction(workflowId: string) {
  const r = await run((tx, u) => createDraft(tx, u, workflowId), ["workflow.design"]);
  revalidatePath("/admin/circuitos", "layout"); return r;
}
export async function wfSaveAction(versionId: string, def: WorkflowDef, notes?: string) {
  const r = await run((tx, u) => saveDraft(tx, u, versionId, def, notes), ["workflow.design"]);
  revalidatePath("/admin/circuitos", "layout"); return r;
}
export async function wfPublishAction(versionId: string) {
  const r = await run((tx, u) => publishVersion(tx, u, versionId), ["workflow.publish"]);
  revalidatePath("/admin/circuitos", "layout"); return r;
}
export async function wfDuplicateAction(workflowId: string, code: string, name: string) {
  const r = await run((tx, u) => duplicateWorkflow(tx, u, workflowId, code, name), ["workflow.design"]);
  revalidatePath("/admin/circuitos", "layout"); return r;
}
export async function wfSimulateAction(def: WorkflowDef, ctx: Record<string, unknown>, overrides: Record<string, string>) {
  return run(async () => runSimulation(def, ctx as any, overrides as any), ["workflow.design"]);
}

/* ───────────── Integración SAP ───────────── */
export async function sapTestAction(company: SapCompany) {
  return run(async () => runIntegrationJob({ operation: "TEST_CONNECTION", companyCode: company, idempotencyKey: `test:${company}:${Date.now()}` }, () => erp().testConnection(company)), ["integration.manage"]);
}
export async function sapInvoicesAction(company: SapCompany, cardCode: string) {
  return run(async () => runIntegrationJob({ operation: "LIST_INVOICES", companyCode: company, idempotencyKey: `inv:${company}:${cardCode}:${Date.now()}`, payload: { cardCode } }, () => erp().listInvoices(company, cardCode)), ["integration.manage"]);
}
