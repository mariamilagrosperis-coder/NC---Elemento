import Link from "next/link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { ticketVisibility } from "@/server/auth/permissions";
import { billingBlockers } from "@/server/workflow/engine";
import { PageHeader, Kpi, Section } from "@/components/ui/basic";
import { TicketTable } from "@/components/ticket-table";
import { listTickets } from "@/server/services/queries";
import { fmtDate, fmtMoney } from "@/lib/format";
import { formatDoc } from "@/lib/documents";

export default async function Page({ searchParams }: { searchParams: Promise<{ vista?: string }> }) {
  const u = await requireUser("billing.manage", "accounts.view");
  const { vista = "habilitadas" } = await searchParams;
  const all = (await listTickets(u, { status: "ABIERTAS", pageSize: 200 })).rows;
  const stageType = new Map((await db.select({ id: s.tasks.ticketId, type: s.tasks.stageType }).from(s.tasks).where(inArray(s.tasks.status, ["ABIERTA", "EN_ESPERA"]))).map((x) => [x.id, x.type]));
  const atBilling = all.filter((r) => stageType.get(r.id) === "FACTURACION");
  const habilitadas: typeof all = [], inconsistentes: (typeof all[number] & { nextAction: string })[] = [];
  for (const r of atBilling) {
    const [t] = await db.select().from(s.tickets).where(eq(s.tickets.id, r.id));
    const b = await billingBlockers(db, t);
    if (b.length) inconsistentes.push({ ...r, nextAction: b.map((x) => x.message).join(" ") }); else habilitadas.push(r);
  }
  const groups: Record<string, { label: string; rows: (typeof all[number] & { nextAction?: string })[] }> = {
    habilitadas: { label: "Habilitadas para emitir", rows: habilitadas.map((r) => ({ ...r, nextAction: "Emitir NC en SAP y registrarla" })) },
    inconsistencias: { label: "Con inconsistencias", rows: inconsistentes },
    aprobaciones: { label: "Bloqueadas por aprobaciones", rows: all.filter((r) => ["APROBACION", "VALIDACION", "TAREA_MANUAL"].includes(stageType.get(r.id) ?? "") || r.status === "PENDIENTE_INFORMACION").map((r) => ({ ...r, nextAction: "Esperando aprobación / información" })) },
    logistica: { label: "Bloqueadas por logística", rows: all.filter((r) => ["LOGISTICA", "RECEPCION"].includes(stageType.get(r.id) ?? "")).map((r) => ({ ...r, nextAction: "Esperando logística / recepción" })) },
    refacturacion: { label: "Pendientes de refacturación", rows: all.filter((r) => stageType.get(r.id) === "REFACTURACION").map((r) => ({ ...r, nextAction: "Registrar refacturación" })) },
  };
  const vis = ticketVisibility(u);
  const emitted = await db.select({ nc: s.creditNotes, company: s.companies.code, ticketId: s.tickets.id, number: s.tickets.number, customer: s.customers.businessName })
    .from(s.creditNotes).innerJoin(s.ticketCreditNotes, eq(s.ticketCreditNotes.creditNoteId, s.creditNotes.id)).innerJoin(s.tickets, eq(s.tickets.id, s.ticketCreditNotes.ticketId))
    .innerJoin(s.customers, eq(s.customers.id, s.tickets.customerId)).innerJoin(s.companies, eq(s.companies.id, s.creditNotes.companyId)).where(vis).orderBy(desc(s.creditNotes.createdAt)).limit(100);
  const pendingAmount = all.filter((r) => stageType.get(r.id) !== "REFACTURACION").reduce((a, r) => a + Number(r.estimatedAmount ?? 0), 0);
  return (
    <>
      <PageHeader title="Facturación" subtitle={can(u, "billing.manage") ? "Bandeja de emisión. La NC se emite manualmente en SAP y se registra aquí." : "Consulta de notas de crédito (Cuentas Corrientes)."} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Object.entries(groups).map(([k, g]) => <Kpi key={k} label={g.label} value={g.rows.length} href={`?vista=${k}`} tone={k === "inconsistencias" && g.rows.length ? "red" : k === "habilitadas" && g.rows.length ? "amber" : undefined} />)}
        <Kpi label="Emitidas (últimas 100)" value={emitted.length} href="?vista=emitidas" tone="green" />
      </div>
      <p className="mb-4 text-sm text-gray-600">Importe pendiente de emisión (estimado): <b>{fmtMoney(pendingAmount)}</b></p>
      {vista === "emitidas" ? (
        <Section title="Notas de crédito emitidas">
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>NC</th><th>Sociedad</th><th>Fecha</th><th className="text-right">Importe</th><th>Ticket</th><th>Cliente</th><th>Referencia</th><th>SAP</th></tr></thead>
            <tbody>{emitted.map((e) => <tr key={e.nc.id + e.ticketId}><td className="font-medium">{formatDoc({ docType: e.nc.docType, letter: e.nc.letter, pointOfSale: e.nc.pointOfSale, number: e.nc.number })}</td><td>{e.company}</td><td>{fmtDate(e.nc.issueDate)}</td>
              <td className="text-right">{fmtMoney(e.nc.amount, e.nc.currency)}</td><td><Link className="text-brand-700" href={`/solicitudes/${e.ticketId}`}>{e.number}</Link></td><td>{e.customer}</td><td className="text-xs">{e.nc.referenceDocument}</td><td>{e.nc.sapDocEntry ?? "—"}</td></tr>)}</tbody></table></div>
        </Section>
      ) : <Section title={groups[vista]?.label ?? "Solicitudes"}><TicketTable rows={groups[vista]?.rows ?? []} /></Section>}
    </>
  );
}
