/** Solicitudes de demostración en distintos estados, ejecutadas a través del motor real. */
import { eq, sql } from "drizzle-orm";
import type { Tx } from "../db";
import * as s from "../db/schema";
import { driver } from "./driver";
import { respondWithChanges, cancelTicket } from "../services/tickets";
import { addCorrectiveAction, updateQualityCase } from "../services/operations";

export async function seedDemoTickets(tx: Tx, _ids: Record<string, string>) {
  const d = driver(tx);
  const made: { id: string; ageDays: number }[] = [];
  const push = (t: { id: string }, ageDays: number) => { made.push({ id: t.id, ageDays }); return t; };

  // 1. Devolución completa (cerrada)
  const t1 = push(await d.create("vendedor1", "01", { customerIdx: 0, items: 2, withdrawal: true }), 24);
  await d.act("gcomercial", t1.id, "APROBADA", "Corresponde según política de devoluciones.");
  await d.logistics("logistica", t1.id);
  await d.receive("deposito", t1.id);
  await d.bill("facturacion", t1.id);

  // 2. Media fallada completa → caso de Calidad
  const t2 = push(await d.create("solicitante", "02", { customerIdx: 1, items: 1, withdrawal: true, description: "Medias con agujeros en la puntera en todo el lote recibido." }), 20);
  await d.act("gcomercial", t2.id, "APROBADA");
  await d.logistics("logistica", t2.id);
  await d.act("gproduccion", t2.id, "VALIDADA", "Falla confirmada por fotos.");
  await d.logistics("logistica2", t2.id);
  await d.receive("deposito", t2.id, { warehouse: "03" });
  await d.bill("facturacion", t2.id);
  const [qc] = await tx.select().from(s.qualityCases).where(eq(s.qualityCases.ticketId, t2.id));
  const cal = await d.as("calidad");
  await updateQualityCase(tx, cal, qc.id, { status: "EN_ANALISIS", defectType: "Agujeros en puntera", analysisDepartment: "Producción — Tejeduría", rootCause: "Desgaste de agujas en máquina 12" });
  await addCorrectiveAction(tx, cal, qc.id, { type: "CORRECTIVA", description: "Reemplazo de agujas y control de máquina 12", department: "Producción", dueDate: "2026-12-30" });

  // 3. Rechazo cliente: pendiente de ingreso a fábrica
  push(await d.create("logistica", "03", { customerIdx: 2, items: 2, withdrawal: false }), 3);

  // 4. Faltante: pendiente de validación y VENCIDO
  push(await d.create("vendedor2", "05", { customerIdx: 3, items: 1, priority: "ALTA" }), 9);

  // 5. Acuerdo comercial: pendiente de aprobación
  push(await d.create("analista", "09", { customerIdx: 4, amount: 320000 }), 2);

  // 6. Pronto pago: pendiente de información
  const t6 = push(await d.create("solicitante", "11", { customerIdx: 5, amount: 85000 }), 5);
  await d.askInfo("gadmin", t6.id, "Indique la fecha de pago y el porcentaje de pronto pago acordado.");

  // 7. Error de administración: rechazo definitivo
  const t7 = push(await d.create("solicitante", "07", { customerIdx: 6, amount: 42000 }), 12);
  await d.act("gadmin", t7.id, "RECHAZADA", "La factura fue correctamente emitida según la orden de compra.");

  // 8. Rechazo de FCE: NC emitida, pendiente de refacturación
  const t8 = push(await d.create("facturacion", "12", { customerIdx: 0, docIdx: 2, amount: 510000 }), 6);
  await d.act("gadmin", t8.id, "APROBADA");
  await d.bill("facturacion", t8.id);

  // 9. Promoción sin factura asociada: habilitada para emitir
  const t9 = push(await d.create("vendedor2", "10", { customerIdx: 7, withDoc: false, amount: 98000, description: "Promoción 2x1 en soquetes durante noviembre — liquidación de la acción." }), 4);
  await d.act("gcomercial", t9.id, "APROBADA");

  // 10. Error gestión de pedido con logística
  const t10 = push(await d.create("analista", "08", { customerIdx: 2, docIdx: 1, items: 1, withdrawal: true, requiresLogistics: true }), 7);
  await d.act("gcomercial", t10.id, "APROBADA");

  // 11. Devolución con recepción parcial → en revisión comercial
  const t11 = push(await d.create("vendedor1", "01", { customerIdx: 4, docIdx: 1, items: 2, withdrawal: true }), 15);
  await d.act("gcomercial", t11.id, "APROBADA");
  await d.logistics("logistica", t11.id);
  await d.receive("deposito", t11.id, { partial: true });

  // 12. Borrador
  push(await d.create("solicitante", "01", { customerIdx: 5, docIdx: 1, items: 1, submit: false, withdrawal: true }), 1);

  // 13. Faltante de stock cancelado
  const t13 = push(await d.create("vendedor2", "04", { customerIdx: 3, docIdx: 2, items: 1 }), 18);
  await cancelTicket(tx, await d.as("vendedor2"), t13.id, "El cliente aceptó la entrega diferida; no corresponde NC.");

  // 14. Devolución con información respondida y aprobación pendiente
  const t14 = push(await d.create("vendedor1", "01", { customerIdx: 6, docIdx: 1, items: 1, withdrawal: true }), 8);
  const ir = await d.askInfo("gcomercial", t14.id);
  await respondWithChanges(tx, await d.as("vendedor1"), { requestId: ir.id, response: "Adjunto fotos. Las cantidades son correctas." });

  // Antigüedad realista para tableros y vencimientos (datos de demostración)
  await tx.execute(sql`alter table ticket_history disable trigger ticket_history_immutable`);
  await tx.execute(sql`alter table approvals disable trigger approvals_immutable`);
  for (const m of made) {
    const shift = sql`(${m.ageDays} || ' days')::interval`;
    await tx.execute(sql`update tickets set created_at = created_at - ${shift}, updated_at = updated_at - ${shift} * 0.5,
      stage_started_at = stage_started_at - ${shift} * 0.6, stage_due_at = stage_due_at - ${shift} * 0.6, due_at = due_at - ${shift},
      closed_at = closed_at - ${shift} * 0.3 where id = ${m.id}`);
    await tx.execute(sql`update tasks set created_at = created_at - ${shift} * 0.6, due_at = due_at - ${shift} * 0.6, completed_at = completed_at - ${shift} * 0.5 where ticket_id = ${m.id}`);
    await tx.execute(sql`update ticket_history set created_at = created_at - ${shift} * 0.6 where ticket_id = ${m.id}`);
    await tx.execute(sql`update approvals set created_at = created_at - ${shift} * 0.5 where ticket_id = ${m.id}`);
  }
  await tx.execute(sql`alter table ticket_history enable trigger ticket_history_immutable`);
  await tx.execute(sql`alter table approvals enable trigger approvals_immutable`);
  // Los correos de demostración no se envían
  await tx.update(s.notificationQueue).set({ status: "DESCARTADO", lastError: "Dato de demostración" });
}
