import { eq, sql } from "drizzle-orm";
import type { Tx } from "../db";
import * as s from "../db/schema";
import { HOLIDAYS_2026, NOTIFICATION_TEMPLATES, PERMISSIONS, REASONS, RESPONSIBLES, ROLES, WORKFLOWS } from "./catalog";
import { publishVersion } from "../services/workflows-admin";
import { hashPassword } from "../auth/core";

/** Configuración base (necesaria también en producción). Idempotente. */
export async function seedConfig(tx: Tx) {
  for (const [code, module, description] of PERMISSIONS)
    await tx.insert(s.permissions).values({ code, module, description }).onConflictDoUpdate({ target: s.permissions.code, set: { module, description } });
  const perms = await tx.select().from(s.permissions);
  for (const r of ROLES) {
    const [role] = await tx.insert(s.roles).values({ code: r.code, name: r.name, isSystem: true }).onConflictDoUpdate({ target: s.roles.code, set: { name: r.name } }).returning();
    for (const p of r.perms) {
      const perm = perms.find((x) => x.code === p);
      if (perm) await tx.insert(s.rolePermissions).values({ roleId: role.id, permissionId: perm.id }).onConflictDoNothing();
    }
  }
  const depts = [["COMERCIAL", "Comercial"], ["ADMINISTRACION", "Administración"], ["PRODUCCION", "Producción"], ["LOGISTICA", "Logística"], ["DEPOSITO", "Depósito / Fábrica"],
    ["FACTURACION", "Facturación"], ["CTAS_CTES", "Cuentas Corrientes"], ["CALIDAD", "Calidad"], ["PMO", "PMO / Procesos"], ["SISTEMAS", "Sistemas"]];
  for (const [code, name] of depts) await tx.insert(s.departments).values({ code, name }).onConflictDoNothing();
  // Sociedades de referencia (razón social y CUIT a completar por Administración)
  await tx.insert(s.companies).values([{ code: "STS", name: "STS (razón social a completar)" }, { code: "RIAG", name: "RIAG (razón social a completar)" }]).onConflictDoNothing();
  await tx.insert(s.warehouses).values([{ code: "01", name: "Almacén 01 — Mercadería en condiciones" }, { code: "02", name: "Almacén 02 — Expedición" }, { code: "03", name: "Almacén 03 — Mercadería fallada / en análisis" }]).onConflictDoNothing();
  const roles = await tx.select().from(s.roles);
  for (const r of RESPONSIBLES) {
    const roleId = r.role ? roles.find((x) => x.code === r.role)!.id : null;
    await tx.insert(s.responsibles).values({ key: r.key, label: r.label, referenceNote: r.referenceNote, roleId }).onConflictDoNothing();
  }
  for (const [code, wf] of Object.entries(WORKFLOWS)) {
    const [existing] = await tx.select().from(s.workflows).where(eq(s.workflows.code, code));
    if (existing) continue;
    const [w] = await tx.insert(s.workflows).values({ code, name: wf.name }).returning();
    const [v] = await tx.insert(s.workflowVersions).values({ workflowId: w.id, version: 1, definition: wf.def as any, notes: "Versión inicial según matriz TO BE" }).returning();
    if (wf.publish) await publishVersion(tx, null, v.id);
  }
  const wfs = await tx.select().from(s.workflows);
  for (const [i, r] of REASONS.entries()) {
    await tx.insert(s.creditNoteReasons).values({
      code: r.code, name: r.name, description: r.description, usageHelp: r.usageHelp, workflowId: wfs.find((w) => w.code === r.workflow)!.id,
      withdrawalRule: r.withdrawalRule, requiresDocument: r.requiresDocument ?? true, requiredFields: (r.requiredFields ?? []) as any, itemFields: (r.itemFields ?? []) as any,
      referenceWarehouse: r.referenceWarehouse ?? null, billingCondition: r.billingCondition, createsQualityCase: r.createsQualityCase ?? false,
      isEnabled: r.isEnabled ?? true, pendingNote: r.pendingNote ?? null, sortOrder: i,
    }).onConflictDoNothing();
  }
  for (const [event, subject, body] of NOTIFICATION_TEMPLATES) await tx.insert(s.notificationTemplates).values({ event, subject, body }).onConflictDoNothing();
  for (const [date, description] of HOLIDAYS_2026) await tx.insert(s.holidays).values({ date, description }).onConflictDoNothing();
  const settings: [string, unknown][] = [
    ["calendar.workHours", { startHour: 9, endHour: 18 }],
    ["sla.defaultStageHours", 16],
    ["company.displayName", "ELEMENTO | Gestión de Notas de Crédito"],
  ];
  for (const [key, value] of settings) await tx.insert(s.appSettings).values({ key, value: value as any }).onConflictDoNothing();
  // SLA de referencia — PENDIENTES DE VALIDACIÓN DEL NEGOCIO
  const existing = await tx.select().from(s.slaConfigurations);
  if (!existing.length) await tx.insert(s.slaConfigurations).values([
    { name: "Total de resolución (referencia)", stageType: "TOTAL", businessHours: 80 },
    { name: "Aprobaciones (referencia)", stageType: "APROBACION", businessHours: 16 },
    { name: "Aprobaciones urgentes (referencia)", stageType: "APROBACION", priority: "URGENTE", businessHours: 4 },
    { name: "Logística (referencia)", stageType: "LOGISTICA", businessHours: 24 },
    { name: "Recepción (referencia)", stageType: "RECEPCION", businessHours: 40 },
    { name: "Facturación (referencia)", stageType: "FACTURACION", businessHours: 16 },
  ]);
}

/* ───────────── Datos de demostración (100 % ficticios) ───────────── */

export const DEMO_PASSWORD = "Elemento2026";
export const DEMO_USERS = [
  ["admin", "Admin", "Sistema", "SISTEMAS", "Administrador del sistema", ["ADMIN"]],
  ["pmo", "Paula", "Moreno", "PMO", "Supervisora de procesos", ["PMO"]],
  ["solicitante", "Sofía", "Ledesma", "COMERCIAL", "Asistente comercial", ["SOLICITANTE"]],
  ["vendedor1", "Valentín", "Rossi", "COMERCIAL", "Vendedor zona AMBA", ["COMERCIAL"]],
  ["vendedor2", "Carla", "Núñez", "COMERCIAL", "Vendedora interior", ["COMERCIAL"]],
  ["analista", "Andrés", "Molina", "COMERCIAL", "Analista comercial", ["ANALISTA_COMERCIAL"]],
  ["gcomercial", "Gabriel", "Correa", "COMERCIAL", "Gerente Comercial", ["GERENCIA_COMERCIAL"]],
  ["gadmin", "Gisela", "Lamas", "ADMINISTRACION", "Gerenta de Administración", ["GERENCIA_ADMINISTRACION"]],
  ["gproduccion", "Federico", "Sosa", "PRODUCCION", "Gerente de Producción", ["GERENCIA_PRODUCCION"]],
  ["logistica", "Lucas", "Benítez", "LOGISTICA", "Coordinador de logística", ["LOGISTICA"]],
  ["logistica2", "Martín", "Díaz", "LOGISTICA", "Analista de logística", ["LOGISTICA"]],
  ["deposito", "Diego", "Paz", "DEPOSITO", "Encargado de depósito", ["DEPOSITO"]],
  ["facturacion", "Florencia", "Ruiz", "FACTURACION", "Analista de facturación", ["FACTURACION"]],
  ["ctacte", "Camila", "Torres", "CTAS_CTES", "Analista de cuentas corrientes", ["CUENTAS_CORRIENTES"]],
  ["calidad", "Carolina", "Ibarra", "CALIDAD", "Responsable de Calidad", ["CALIDAD"]],
] as const;

function cuitWithDv(base10: string) {
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((a, wi, i) => a + wi * Number(base10[i]), 0);
  let dv = 11 - (sum % 11); if (dv === 11) dv = 0; if (dv === 10) dv = 9;
  return base10 + dv;
}

export async function seedDemoMasters(tx: Tx) {
  const depts = await tx.select().from(s.departments);
  const roles = await tx.select().from(s.roles);
  const hash = await hashPassword(DEMO_PASSWORD);
  const ids: Record<string, string> = {};
  for (const [username, firstName, lastName, dept, position, roleCodes] of DEMO_USERS) {
    const [u] = await tx.insert(s.users).values({
      username, firstName, lastName, email: `${username}@demo.elemento.invalid`, passwordHash: hash, position, isDemo: true,
      departmentId: depts.find((d) => d.code === dept)!.id,
    }).onConflictDoUpdate({ target: s.users.username, set: { isActive: true } }).returning();
    ids[username] = u.id;
    for (const rc of roleCodes) await tx.insert(s.userRoles).values({ userId: u.id, roleId: roles.find((r) => r.code === rc)!.id }).onConflictDoNothing();
  }
  // Jerarquía para escalamientos
  for (const [u, m] of [["vendedor1", "gcomercial"], ["vendedor2", "gcomercial"], ["analista", "gcomercial"], ["solicitante", "gcomercial"], ["logistica", "gproduccion"], ["logistica2", "gproduccion"], ["deposito", "gproduccion"], ["facturacion", "gadmin"], ["ctacte", "gadmin"], ["calidad", "gproduccion"]])
    await tx.update(s.users).set({ managerId: ids[m] }).where(eq(s.users.id, ids[u]));
  // Responsables nominales de referencia (modificables desde Administración → Responsables)
  for (const [key, user] of [["GER_COMERCIAL", "gcomercial"], ["GER_ADMINISTRACION", "gadmin"], ["GER_PRODUCCION", "gproduccion"], ["APROBACION_INTERMEDIA", "gproduccion"]])
    await tx.update(s.responsibles).set({ userId: ids[user] }).where(eq(s.responsibles.key, key));

  const custs = [
    ["C00101", "Distribuidora Del Sur S.A.", "3071234567", "vendedor1"], ["C00102", "Tienda Andina S.R.L.", "3070987654", "vendedor1"],
    ["C00103", "Deportes Río Claro S.A.", "3071112223", "vendedor2"], ["C00104", "Mayorista Pampa Textil S.A.", "3070555444", "vendedor2"],
    ["C00105", "Calzados y Medias Norte S.R.L.", "3071999888", "vendedor1"], ["C00106", "Supermercados La Ribera S.A.", "3070333222", "vendedor2"],
    ["C00107", "Boutique Patagonia S.A.S.", "3071444555", "vendedor1"], ["C00108", "Cadena Litoral S.A.", "3070777666", "vendedor2"],
  ] as const;
  const custIds: string[] = [];
  for (const [code, name, cuit, vend] of custs) {
    const [c] = await tx.insert(s.customers).values({ code, businessName: name, cuit: cuitWithDv(cuit), email: `compras@${code.toLowerCase()}.demo.invalid` }).onConflictDoNothing().returning();
    if (!c) continue;
    custIds.push(c.id);
    await tx.insert(s.customerAddresses).values({ customerId: c.id, street: `Av. Ficticia ${100 + custIds.length * 37}`, city: "Ciudad de ejemplo", province: "Buenos Aires", contactName: "Contacto de compras", contactPhone: "011 4000-0000" });
    await tx.insert(s.customerAssignments).values([
      { customerId: c.id, userId: ids[vend], kind: "VENDEDOR" }, { customerId: c.id, userId: ids.analista, kind: "ANALISTA" }, { customerId: c.id, userId: ids.ctacte, kind: "CTA_CTE" },
    ]).onConflictDoNothing();
  }
  const prods = [
    ["MED-1001", "Media deportiva caña alta negra T2"], ["MED-1002", "Media deportiva caña alta blanca T2"], ["MED-1003", "Media soquete algodón gris T1"],
    ["MED-1004", "Media soquete algodón negra T3"], ["MED-2001", "Media vestir hombre lisa azul"], ["MED-2002", "Media vestir hombre rayada"],
    ["MED-3001", "Media infantil estampada T0"], ["MED-3002", "Media infantil antideslizante T1"], ["MED-4001", "Media térmica invierno T2"],
    ["MED-4002", "Media compresión running T2"], ["MED-5001", "Pack x3 soquetes surtidos"], ["MED-5002", "Pack x6 media colegial blanca"],
  ];
  for (const [code, description] of prods) await tx.insert(s.products).values({ code, description, uom: "PAR", isBatchManaged: code.startsWith("MED-4") }).onConflictDoNothing();
  const allProds = await tx.select().from(s.products);
  const comps = await tx.select().from(s.companies);
  let n = 58700;
  for (const [ci, customerId] of custIds.entries()) {
    for (let k = 0; k < 3; k++) {
      n += 7;
      const company = comps[(ci + k) % 2];
      const lines = [0, 1, 2].map((j) => ({ p: allProds[(ci * 3 + k + j * 4) % allProds.length], q: 48 * (j + 1 + k), price: 1850 + 150 * j + ci * 20 }));
      const total = lines.reduce((a, l) => a + l.q * l.price, 0);
      const [doc] = await tx.insert(s.sourceDocuments).values({
        companyId: company.id, customerId, docType: k === 2 && ci % 3 === 0 ? "FCE" : "FC", letter: "A", pointOfSale: 2, number: n,
        issueDate: `2026-${String(9 + k).padStart(2, "0")}-${String(5 + ci).padStart(2, "0")}`, total: total.toFixed(2),
      }).onConflictDoNothing().returning();
      if (doc) await tx.insert(s.sourceDocumentLines).values(lines.map((l, j) => ({ sourceDocumentId: doc.id, lineNum: j + 1, productId: l.p.id, quantity: String(l.q), unitPrice: String(l.price), priceList: "Lista mayorista", warehouseCode: "02" })));
    }
  }
  return ids;
}

export { sql };
