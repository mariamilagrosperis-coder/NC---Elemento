import { beforeAll, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import * as s from "@/server/db/schema";
import { prepareDb, inTx } from "./helpers";
import { driver } from "@/server/seed/driver";
import type { Tx } from "@/server/db";
import { billingBlockers, completeTask, currentOpenTask, reassignTask } from "@/server/workflow/engine";
import { respondWithChanges, cancelTicket, addComment, validateTicket, ticketInputSchema } from "@/server/services/tickets";
import { createDraft, saveDraft, publishVersion, runSimulation } from "@/server/services/workflows-admin";
import { loadUserContext, ticketVisibility } from "@/server/auth/permissions";
import { WORKFLOWS } from "@/server/seed/catalog";
import { WITHDRAWAL_MISMATCH_MSG } from "@/lib/constants";
import { parseDocNumber } from "@/lib/documents";
import { addBusinessHours } from "@/lib/business-time";

beforeAll(async () => { await prepareDb(); }, 120_000);

/** Ejecuta en un savepoint y devuelve el mensaje de error esperado. */
async function fails(tx: Tx, fn: (d: ReturnType<typeof driver>, sp: Tx) => Promise<unknown>): Promise<string> {
  try { await tx.transaction(async (sp) => { await fn(driver(sp), sp); }); } catch (e) { return (e as Error).message; }
  throw new Error("Se esperaba un error y la operación se completó");
}
const stageOf = async (tx: Tx, id: string) => (await tx.select().from(s.tickets).where(eq(s.tickets.id, id)))[0];

describe("Derivación automática de los 13 motivos", () => {
  const expected: Record<string, { first: string | null; status: string }> = {
    "01": { first: "APROBACION", status: "EN_PROCESO" }, "02": { first: "APROBACION", status: "EN_PROCESO" },
    "03": { first: "RECEPCION", status: "EN_PROCESO" }, "04": { first: "VALIDACION", status: "EN_PROCESO" },
    "05": { first: "VALIDACION", status: "EN_PROCESO" }, "06": { first: "APROBACION", status: "EN_PROCESO" },
    "07": { first: "APROBACION", status: "EN_PROCESO" }, "08": { first: "APROBACION", status: "EN_PROCESO" },
    "09": { first: "APROBACION", status: "EN_PROCESO" }, "10": { first: "APROBACION", status: "EN_PROCESO" },
    "11": { first: "APROBACION", status: "EN_PROCESO" }, "12": { first: "APROBACION", status: "EN_PROCESO" },
  };
  for (const [code, exp] of Object.entries(expected)) {
    it(`motivo ${code} inicia en ${exp.first}`, () => inTx(async (tx, d) => {
      const items = ["01", "02", "03", "04", "05", "08"].includes(code) ? 1 : 0;
      const withdrawal = ["01", "02"].includes(code);
      const t = await d.create("solicitante", code, { items, withdrawal, withDoc: code !== "10", docIdx: code === "12" ? 2 : 0, customerIdx: code === "12" ? 0 : 1 });
      const fresh = await stageOf(tx, t.id);
      expect(fresh.status).toBe(exp.status);
      expect(fresh.currentStageKey).toBe(exp.first);
    }));
  }
  it("motivo 13 (Marketing) está bloqueado hasta confirmar el aprobador", () => inTx(async (tx) => {
    const msg = await fails(tx, (d) => d.create("solicitante", "13", { withDoc: false, amount: 1000 }));
    expect(msg).toMatch(/Revise los datos/);
  }));
  it("todas las definiciones iniciales son válidas y simulan hasta el cierre", () => {
    for (const [code, wf] of Object.entries(WORKFLOWS)) {
      const sim = runSimulation(wf.def, { withdrawal: true, requiresLogistics: true });
      expect(sim.errors, code).toEqual([]);
      expect(sim.steps.at(-1)?.type, code).toBe("CIERRE");
    }
  });
});

describe("Circuitos completos", () => {
  it("Devolución: aprobación → logística → recepción → facturación → cierre", () => inTx(async (tx, d) => {
    const t = await d.create("vendedor1", "01", { items: 2, withdrawal: true });
    await d.act("gcomercial", t.id, "APROBADA");
    expect((await stageOf(tx, t.id)).currentStageKey).toBe("LOGISTICA");
    await d.logistics("logistica", t.id);
    expect((await stageOf(tx, t.id)).currentStageKey).toBe("RECEPCION");
    await d.receive("deposito", t.id);
    expect((await stageOf(tx, t.id)).currentStageKey).toBe("FACTURACION");
    await d.bill("facturacion", t.id);
    const end = await stageOf(tx, t.id);
    expect(end.status).toBe("COMPLETADA");
    expect(end.closedAt).toBeTruthy();
  }));

  it("Rechazo cliente no requiere aprobación y factura tras el ingreso", () => inTx(async (tx, d) => {
    const t = await d.create("logistica", "03", { items: 1 });
    await d.receive("deposito", t.id);
    await d.bill("facturacion", t.id);
    expect((await stageOf(tx, t.id)).status).toBe("COMPLETADA");
  }));

  it("Media fallada genera automáticamente el caso de Calidad vinculado", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "02", { items: 1, withdrawal: true });
    await d.act("gcomercial", t.id, "APROBADA");
    await d.logistics("logistica", t.id);
    await d.act("gproduccion", t.id, "VALIDADA");
    await d.logistics("logistica", t.id);
    await d.receive("deposito", t.id, { warehouse: "03" });
    await d.bill("facturacion", t.id);
    const qc = await tx.select().from(s.qualityCases).where(eq(s.qualityCases.ticketId, t.id));
    expect(qc).toHaveLength(1);
    expect(qc[0].number).toMatch(/^CAL-\d{4}-\d{4}$/);
    expect((await stageOf(tx, t.id)).status).toBe("COMPLETADA");
  }));

  it("Faltante sin movimiento físico va directo a facturación; con movimiento pasa por recepción", () => inTx(async (tx, d) => {
    const a = await d.create("vendedor2", "05", { items: 1 });
    await d.act("logistica", a.id, "VALIDADA");
    await d.act("gproduccion", a.id, "APROBADA");
    expect((await stageOf(tx, a.id)).currentStageKey).toBe("FACTURACION");
    const b = await d.create("vendedor2", "05", { items: 1, docIdx: 1, requiresLogistics: true });
    await d.act("logistica", b.id, "VALIDADA");
    await d.act("gproduccion", b.id, "APROBADA");
    expect((await stageOf(tx, b.id)).currentStageKey).toBe("RECEPCION");
  }));

  it("Rechazo de FCE: NC emitida → seguimiento de refacturación → cierre", () => inTx(async (tx, d) => {
    const t = await d.create("facturacion", "12", { customerIdx: 0, docIdx: 2 });
    await d.act("gadmin", t.id, "APROBADA");
    await d.bill("facturacion", t.id);
    const mid = await stageOf(tx, t.id);
    expect(mid.operationalStatus).toBe("PENDIENTE_REFACTURACION");
    await d.rebill("facturacion", t.id);
    const end = await stageOf(tx, t.id);
    expect(end.status).toBe("COMPLETADA");
    expect(end.rebillDocument).toBeTruthy();
  }));
});

describe("Aprobaciones", () => {
  it("el rechazo exige justificación y deja el ticket para cancelación del solicitante", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "07", { amount: 5000 });
    expect(await fails(tx, (dd) => dd.act("gadmin", t.id, "RECHAZADA"))).toMatch(/justificación/);
    await d.act("gadmin", t.id, "RECHAZADA", "No corresponde");
    const r = await stageOf(tx, t.id);
    expect(r.status).toBe("RECHAZADA");
    expect(r.finalRejection).toBe(true);
    await cancelTicket(tx, await d.as("solicitante"), t.id, "Rechazada por gerencia");
    expect((await stageOf(tx, t.id)).status).toBe("CANCELADA");
  }));

  it("un usuario sin el rol/asignación no puede aprobar", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000 });
    expect(await fails(tx, (dd) => dd.act("gadmin", t.id, "APROBADA"))).toMatch(/asignada a otro|permisos/);
    expect(await fails(tx, (dd) => dd.act("solicitante", t.id, "APROBADA"))).toMatch(/permisos/);
  }));

  it("evita la doble ejecución de una aprobación", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000 });
    const task = await currentOpenTask(tx, t.id);
    const u = await d.as("gcomercial");
    await completeTask(tx, u, { ticketId: t.id, taskId: task!.id, outcome: "APROBADA" });
    expect(await fails(tx, (_d, sp) => completeTask(sp, u, { ticketId: t.id, taskId: task!.id, outcome: "APROBADA" }))).toMatch(/ya fue ejecutada|cambió de etapa/);
    const n = await tx.select().from(s.approvals).where(eq(s.approvals.ticketId, t.id));
    expect(n).toHaveLength(1);
  }));

  it("la delegación permite aprobar en nombre del titular y queda registrada", () => inTx(async (tx, d) => {
    const gc = await d.as("gcomercial"); const an = await d.as("analista");
    await tx.insert(s.delegations).values({ fromUserId: gc.id, toUserId: an.id, startsAt: "2020-01-01", endsAt: "2099-12-31", reason: "Vacaciones" });
    const t = await d.create("solicitante", "09", { amount: 5000 });
    await d.act("analista", t.id, "APROBADA");
    const a = await d.lastApproval(t.id);
    expect(a.approverId).toBe(an.id);
    expect(a.onBehalfOfId).toBe(gc.id);
  }));

  it("las aprobaciones no pueden modificarse retroactivamente (restricción en base de datos)", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000 });
    await d.act("gcomercial", t.id, "APROBADA");
    const msg = await fails(tx, (_d, sp) => sp.execute(sql`update approvals set decision = 'RECHAZADA' where ticket_id = ${t.id}`));
    expect(msg).toMatch(/retroactivamente|Failed query/);
  }));
});

describe("Solicitud de información y corrección", () => {
  it("el ticket queda pendiente, vuelve a la etapa que pidió la info y mide la espera", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "11", { amount: 5000 });
    const ir = await d.askInfo("gadmin", t.id);
    expect((await stageOf(tx, t.id)).status).toBe("PENDIENTE_INFORMACION");
    expect(await fails(tx, (dd) => dd.act("gadmin", t.id, "APROBADA"))).toMatch(/espera de información/);
    await respondWithChanges(tx, await d.as("solicitante"), { requestId: ir.id, response: "Pago realizado el 01/12, 3 %." });
    const back = await stageOf(tx, t.id);
    expect(back.status).toBe("EN_PROCESO");
    expect(back.currentStageKey).toBe("APROBACION");
    // El ciclo puede repetirse
    const ir2 = await d.askInfo("gadmin", t.id, "Adjunte el recibo.");
    await respondWithChanges(tx, await d.as("solicitante"), { requestId: ir2.id, response: "Adjuntado." });
    await d.act("gadmin", t.id, "APROBADA");
    expect((await stageOf(tx, t.id)).currentStageKey).toBe("FACTURACION");
  }));

  it("modificar datos relevantes luego de aprobar invalida y repite la aprobación", () => inTx(async (tx, d) => {
    const t = await d.create("vendedor1", "01", { items: 1, withdrawal: true });
    await d.act("gcomercial", t.id, "APROBADA");
    const ir = await d.askInfo("logistica", t.id, "Confirme el importe.");
    await respondWithChanges(tx, await d.as("vendedor1"), { requestId: ir.id, response: "Corrijo importe", changes: { estimatedAmount: 999999 } });
    const r = await stageOf(tx, t.id);
    expect(r.currentStageKey).toBe("APROBACION");
    const inv = await tx.select().from(s.approvals).where(and(eq(s.approvals.ticketId, t.id), eq(s.approvals.invalidated, true)));
    expect(inv).toHaveLength(1);
    const hist = await tx.select().from(s.ticketHistory).where(and(eq(s.ticketHistory.ticketId, t.id), eq(s.ticketHistory.action, "MODIFICACION_DATOS")));
    expect(hist).toHaveLength(1);
  }));
});

describe("Validaciones de la solicitud", () => {
  it("retiro = Sí en un motivo que no lo admite muestra el mensaje exacto", () => inTx(async (tx, d) => {
    const r = await d.reason("07"); const c = await d.company("STS");
    const [cust] = await tx.select().from(s.customers).limit(1);
    const v = await validateTicket(tx, ticketInputSchema.parse({ origin: "RECLAMO_CLIENTE", customerId: cust.id, companyId: c.id, reasonId: r.id, docType: "FC", docRef: "2-58707", description: "Error en la factura emitida", withdrawal: true }));
    expect(v.errors.withdrawal).toBe(WITHDRAWAL_MISMATCH_MSG);
  }));
  it("descripción obligatoria, artículos obligatorios en parcial, cantidades válidas, formato de comprobante", () => inTx(async (tx, d) => {
    const r = await d.reason("01"); const c = await d.company("STS");
    const [cust] = await tx.select().from(s.customers).limit(1);
    const v = await validateTicket(tx, ticketInputSchema.parse({ origin: "RECLAMO_CLIENTE", customerId: cust.id, companyId: c.id, reasonId: r.id, docType: "FC", docRef: "abc", description: "", scope: "PARCIAL" }));
    expect(v.errors.description).toBeTruthy();
    expect(v.errors.items).toBeTruthy();
    expect(v.errors.docRef).toMatch(/Formato/);
    const v2 = await validateTicket(tx, ticketInputSchema.parse({ origin: "RECLAMO_CLIENTE", customerId: cust.id, companyId: c.id, reasonId: r.id, docType: "FC", docRef: "2-58707", description: "Descripción suficiente", scope: "PARCIAL", items: [{ productCode: "MED-1001", qtyInvoiced: 10, qtyClaimed: 20 }, { productCode: "MED-1002", qtyClaimed: -1 }] }));
    expect(v2.errors["items.0"]).toMatch(/supera/);
    expect(v2.errors["items.1"]).toMatch(/negativos/);
  }));
  it("detecta solicitudes duplicadas y exige confirmación", () => inTx(async (tx, d) => {
    await d.create("vendedor1", "01", { items: 1, withdrawal: true });
    const msg = await fails(tx, (dd) => dd.create("vendedor1", "01", { items: 1, withdrawal: true, confirmDuplicate: false }));
    expect(msg).toMatch(/Revise los datos/);
  }));
  it("parsea comprobantes en formato Elemento y fiscal", () => {
    expect(parseDocNumber("2-58745")).toEqual({ pointOfSale: 2, number: 58745 });
    expect(parseDocNumber("A-0002-00058745")).toEqual({ letter: "A", pointOfSale: 2, number: 58745 });
    expect(parseDocNumber("2/58745")).toBeNull();
  });
});

describe("Facturación", () => {
  it("bloquea la emisión sin aprobaciones o sin recepción requerida", () => inTx(async (tx, d) => {
    const t = await d.create("vendedor1", "01", { items: 1, withdrawal: true });
    expect(await fails(tx, (dd) => dd.bill("facturacion", t.id))).toMatch(/no está habilitada/);
    const fresh = await stageOf(tx, t.id);
    const b = await billingBlockers(tx, fresh);
    expect(b.map((x) => x.kind)).toContain("ETAPA");
  }));
  it("la recepción parcial genera revisión y no habilita la facturación automáticamente", () => inTx(async (tx, d) => {
    const t = await d.create("vendedor1", "01", { items: 2, withdrawal: true });
    await d.act("gcomercial", t.id, "APROBADA");
    await d.logistics("logistica", t.id);
    const r = await d.receive("deposito", t.id, { partial: true });
    expect(r.isPartial).toBe(true);
    expect((await stageOf(tx, t.id)).currentStageKey).toBe("REVISION_PARCIAL");
    expect(await fails(tx, (dd) => dd.bill("facturacion", t.id))).toMatch(/no está habilitada/);
    await d.act("analista", t.id, "COMPLETADA", "Se acredita lo recibido.");
    await d.bill("facturacion", t.id);
    expect((await stageOf(tx, t.id)).status).toBe("COMPLETADA");
  }));
  it("evita la doble emisión de una NC (mismo número) y admite varias NC por solicitud", () => inTx(async (tx, d) => {
    const a = await d.create("solicitante", "09", { amount: 5000, customerIdx: 2 });
    await d.act("gcomercial", a.id, "APROBADA");
    await d.bill("facturacion", a.id, { number: 777, isFinal: false, amount: 2000 });
    await d.bill("facturacion", a.id, { number: 778, isFinal: true, amount: 3000 });
    const links = await tx.select().from(s.ticketCreditNotes).where(eq(s.ticketCreditNotes.ticketId, a.id));
    expect(links).toHaveLength(2);
    const b = await d.create("solicitante", "09", { amount: 6000, customerIdx: 4 }); // misma sociedad que «a»
    await d.act("gcomercial", b.id, "APROBADA");
    expect(await fails(tx, (dd) => dd.bill("facturacion", b.id, { number: 777 }))).toMatch(/Ya existe una nota de crédito/);
  }));
  it("no se puede cancelar una solicitud con NC emitida", () => inTx(async (tx, d) => {
    const t = await d.create("facturacion", "12", { customerIdx: 0, docIdx: 2 });
    await d.act("gadmin", t.id, "APROBADA");
    await d.bill("facturacion", t.id);
    expect(await fails(tx, async (dd, sp) => cancelTicket(sp, await dd.as("facturacion"), t.id, "x"))).toMatch(/notas de crédito emitidas/);
  }));
});

describe("Versionado de circuitos", () => {
  it("una nueva versión publicada no altera tickets en curso", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000 });
    const before = (await stageOf(tx, t.id)).workflowVersionId;
    const admin = await d.as("admin");
    const wf = (await tx.select().from(s.workflows).where(eq(s.workflows.code, "WF_ACUERDOS_COMERCIALES")))[0];
    const draft = await createDraft(tx, admin, wf.id);
    const def = structuredClone(draft.definition) as any;
    def.stages.find((x: any) => x.key === "APROBACION").responsibleKey = "GER_ADMINISTRACION";
    expect(await saveDraft(tx, admin, draft.id, def)).toEqual([]);
    await publishVersion(tx, admin, draft.id);
    const t2 = await d.create("solicitante", "09", { amount: 7000, customerIdx: 3 });
    expect((await stageOf(tx, t.id)).workflowVersionId).toBe(before);
    expect((await stageOf(tx, t2.id)).workflowVersionId).toBe(draft.id);
    await d.act("gcomercial", t.id, "APROBADA"); // el ticket viejo sigue con Gerencia Comercial
    await d.act("gadmin", t2.id, "APROBADA");    // el nuevo usa el nuevo responsable
  }));
  it("no permite publicar circuitos inválidos", () => inTx(async (tx, d) => {
    const admin = await d.as("admin");
    const wf = (await tx.select().from(s.workflows).where(eq(s.workflows.code, "WF_PROMOCIONES")))[0];
    const draft = await createDraft(tx, admin, wf.id);
    const def = structuredClone(draft.definition) as any;
    def.transitions = def.transitions.filter((x: any) => x.from !== "FACTURACION");
    await saveDraft(tx, admin, draft.id, def);
    expect(await fails(tx, (_d, sp) => publishVersion(sp, admin, draft.id))).toMatch(/errores/);
  }));
});

describe("Seguridad y visibilidad", () => {
  it("un usuario sin permisos no ve solicitudes ajenas", () => inTx(async (tx, d) => {
    const t = await d.create("vendedor1", "09", { amount: 5000, customerIdx: 0 });
    const cal = (await loadUserContext((await d.as("calidad")).id, tx))!;
    const rows = await tx.select({ id: s.tickets.id }).from(s.tickets).where(and(eq(s.tickets.id, t.id), ticketVisibility(cal)));
    expect(rows).toHaveLength(0);
    const fac = await d.as("facturacion");
    const rows2 = await tx.select({ id: s.tickets.id }).from(s.tickets).where(and(eq(s.tickets.id, t.id), ticketVisibility(fac)));
    expect(rows2).toHaveLength(1);
  }));
  it("menciones notifican al usuario mencionado; observadores automáticos", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000, customerIdx: 0 });
    const obs = await tx.select().from(s.ticketObservers).where(eq(s.ticketObservers.ticketId, t.id));
    expect(obs.length).toBeGreaterThanOrEqual(3); // vendedor, analista, cuentas corrientes
    await addComment(tx, await d.as("solicitante"), t.id, "Consulta para @ctacte sobre el saldo");
    const ct = await d.as("ctacte");
    const n = await tx.select().from(s.notifications).where(and(eq(s.notifications.userId, ct.id), eq(s.notifications.event, "MENCION")));
    expect(n).toHaveLength(1);
  }));
  it("reasignación auditada", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000 });
    const task = await d.openTask(t.id);
    const pmo = await d.as("pmo"); const gadmin = await d.as("gadmin");
    await reassignTask(tx, pmo, { taskId: task!.id, toUserId: gadmin.id, reason: "Ausencia" });
    await d.act("gadmin", t.id, "APROBADA");
    const a = await tx.select().from(s.auditLogs).where(eq(s.auditLogs.action, "TASK_REASSIGN"));
    expect(a.length).toBeGreaterThan(0);
  }));
  it("el historial es inmutable", () => inTx(async (tx, d) => {
    const t = await d.create("solicitante", "09", { amount: 5000 });
    expect(await fails(tx, (_d, sp) => sp.execute(sql`update ticket_history set description = 'x' where ticket_id = ${t.id}`))).toBeTruthy();
  }));
});

describe("SLA en horas hábiles", () => {
  it("salta fines de semana y feriados", () => {
    const cal = { startHour: 9, endHour: 18, holidays: new Set(["2026-12-25"]) };
    // jueves 24/12/2026 17:00 (AR) + 2 h hábiles → lunes 28/12 10:00 (25 feriado, 26-27 fin de semana)
    const due = addBusinessHours(new Date("2026-12-24T17:00:00-03:00"), 2, cal);
    expect(due.toISOString()).toBe(new Date("2026-12-28T10:00:00-03:00").toISOString());
  });
});
