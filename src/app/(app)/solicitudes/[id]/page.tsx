import Link from "next/link";
import { notFound } from "next/navigation";
import { aliasedTable, and, asc, desc, eq, inArray } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { assertCanViewTicket } from "@/server/auth/permissions";
import { availableActions, billingBlockers, buildContext, loadDefinition, currentOpenTask } from "@/server/workflow/engine";
import { simulate, getStage } from "@/server/workflow/definition";
import type { Outcome, WorkflowDef } from "@/server/workflow/types";
import { priorCreditForDocument } from "@/server/services/tickets";
import { StatusBadge, OpStatus, PriorityBadge, SemaphoreDot } from "@/components/ui/badges";
import { Section, Empty } from "@/components/ui/basic";
import { TaskActions, RespondInfo, CancelTicket, CommentBox, AddObserver, LogisticsForm, ReceptionForm, BillingForm, RebillForm } from "@/components/ticket-actions";
import { fmtDate, fmtDateTime, fmtMoney, fmtNumber, daysSince, fullName } from "@/lib/format";
import { formatDoc } from "@/lib/documents";
import { ORIGINS, ATTACHMENT_CATEGORIES, LOGISTICS_STATUS, QUALITY_STATUS } from "@/lib/constants";
import { STAGE_TYPES } from "@/server/workflow/types";
import { ForbiddenError } from "@/server/services/errors";
import { ROLES } from "@/server/seed/catalog";
const roleName = (c?: string | null) => ROLES.find((r) => r.code === c)?.name ?? c ?? "";

export default async function TicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> }) {
  const u = await requireUser();
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  try { await assertCanViewTicket(u, id); } catch (e) { if (e instanceof ForbiddenError) notFound(); throw e; }
  const [t] = await db.select().from(s.tickets).where(eq(s.tickets.id, id));
  const [customer] = await db.select().from(s.customers).where(eq(s.customers.id, t.customerId));
  const [address] = await db.select().from(s.customerAddresses).where(eq(s.customerAddresses.customerId, t.customerId)).limit(1);
  const [company] = await db.select().from(s.companies).where(eq(s.companies.id, t.companyId));
  const [reason] = await db.select().from(s.creditNoteReasons).where(eq(s.creditNoteReasons.id, t.reasonId));
  const people = await db.select().from(s.users);
  const person = (pid?: string | null) => people.find((p) => p.id === pid);
  const items = await db.select().from(s.ticketItems).where(eq(s.ticketItems.ticketId, id));
  const attachments = await db.select().from(s.ticketAttachments).where(eq(s.ticketAttachments.ticketId, id)).orderBy(asc(s.ticketAttachments.createdAt));
  const comments = await db.select().from(s.ticketComments).where(eq(s.ticketComments.ticketId, id)).orderBy(asc(s.ticketComments.createdAt));
  const observers = await db.select().from(s.ticketObservers).where(eq(s.ticketObservers.ticketId, id));
  const hist = await db.select().from(s.ticketHistory).where(eq(s.ticketHistory.ticketId, id)).orderBy(asc(s.ticketHistory.createdAt));
  const taskRows = await db.select().from(s.tasks).where(eq(s.tasks.ticketId, id)).orderBy(asc(s.tasks.createdAt));
  const approvalRows = await db.select().from(s.approvals).where(eq(s.approvals.ticketId, id)).orderBy(asc(s.approvals.createdAt));
  const infoReqs = await db.select().from(s.informationRequests).where(eq(s.informationRequests.ticketId, id)).orderBy(asc(s.informationRequests.requestedAt));
  const [logi] = await db.select().from(s.logisticsOperations).where(eq(s.logisticsOperations.ticketId, id));
  const receipts = await db.select().from(s.goodsReceipts).where(eq(s.goodsReceipts.ticketId, id));
  const ncs = await db.select({ nc: s.creditNotes, company: s.companies.code }).from(s.ticketCreditNotes).innerJoin(s.creditNotes, eq(s.creditNotes.id, s.ticketCreditNotes.creditNoteId))
    .innerJoin(s.companies, eq(s.companies.id, s.creditNotes.companyId)).where(eq(s.ticketCreditNotes.ticketId, id));
  const [qc] = await db.select().from(s.qualityCases).where(eq(s.qualityCases.ticketId, id));
  const { task, actions, onBehalfOf } = await availableActions(db, u, t);
  const openTask = task ?? (await currentOpenTask(db, id));
  const def = t.workflowVersionId ? await loadDefinition(db, t.workflowVersionId) : null;
  const [version] = t.workflowVersionId ? await db.select().from(s.workflowVersions).where(eq(s.workflowVersions.id, t.workflowVersionId)) : [];
  const blockers = openTask?.stageType === "FACTURACION" ? (await billingBlockers(db, t)).map((b) => b.message) : [];
  const prior = await priorCreditForDocument(db, t);
  const pendingInfo = infoReqs.find((r) => r.status === "PENDIENTE" && r.requestedTo === u.id);
  const sourceLines = t.sourceDocumentId ? await db.select({ l: s.sourceDocumentLines, p: s.products }).from(s.sourceDocumentLines).innerJoin(s.products, eq(s.products.id, s.sourceDocumentLines.productId)).where(eq(s.sourceDocumentLines.sourceDocumentId, t.sourceDocumentId)) : [];
  const allCompanies = await db.select().from(s.companies);
  const warehouses = await db.select().from(s.warehouses).where(eq(s.warehouses.isActive, true));
  const activeUsers = people.filter((p) => p.isActive);

  // Progreso del circuito: recorrido previsto con el contexto real + etapas efectivamente ejecutadas
  let progress: { key: string; name: string; type: string; state: "done" | "current" | "pending" | "waiting" }[] = [];
  if (def) {
    const overrides: Record<string, Outcome> = {};
    for (const tk of taskRows) if (tk.outcome && tk.status === "COMPLETADA") overrides[tk.stageKey] = tk.outcome as Outcome;
    const steps = simulate(def as WorkflowDef, await buildContext(db, t), overrides);
    const current = openTask?.stageKey;
    let seenCurrent = false;
    progress = steps.filter((st) => !["INICIO", "CONDICION"].includes(st.stage.type)).map((st) => {
      const base = { key: st.stage.key, name: st.stage.name, type: st.stage.type };
      if (t.status === "COMPLETADA") return { ...base, state: "done" as const };
      if (st.stage.key === current) { seenCurrent = true; return { ...base, state: openTask?.status === "EN_ESPERA" ? ("waiting" as const) : ("current" as const) }; }
      if (seenCurrent) return { ...base, state: "pending" as const };
      return { ...base, state: taskRows.some((x) => x.stageKey === st.stage.key && x.status === "COMPLETADA") ? ("done" as const) : ("pending" as const) };
    });
    if (t.status === "CANCELADA" || t.status === "RECHAZADA") progress = progress.map((p) => (p.state === "current" ? { ...p, state: "pending" } : p));
  }
  const fmtUser = (pid?: string | null) => fullName(person(pid));
  const stageHelp = def && openTask ? getStage(def, openTask.stageKey).help : undefined;
  const docLabel = t.docNumber ? formatDoc({ docType: t.docType, letter: t.docLetter, pointOfSale: t.docPointOfSale, number: t.docNumber }) : "Sin comprobante asociado";
  const itemFields = (reason.itemFields as string[]) ?? [];

  return (
    <div className="space-y-6">
      {sp.creado === "1" && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Solicitud <b>{t.number}</b> enviada. El circuito se inició automáticamente según el motivo.</div>}
      {sp.creado === "0" && <div className="rounded-lg bg-sky-50 p-3 text-sm text-sky-800">Borrador <b>{t.number}</b> guardado.</div>}

      {/* Encabezado */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold">{t.number}</h1><StatusBadge status={t.status} historical={t.isHistorical} /><PriorityBadge value={t.priority} />
              {t.legacyNumber && <span className="badge bg-violet-50 text-violet-700">InvGate {t.legacyNumber}</span>}</div>
            <p className="mt-1 text-sm text-gray-700"><b>{customer.businessName}</b> · {customer.code} · {company.code}</p>
            <p className="text-sm text-gray-600">{reason.code} – {reason.name}</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
            <div><dt className="text-xs text-gray-500">Etapa actual</dt><dd className="font-medium">{t.currentStageName ?? "—"}</dd><dd><OpStatus value={t.operationalStatus} /></dd></div>
            <div><dt className="text-xs text-gray-500">Responsable actual</dt><dd className="font-medium">{t.currentAssigneeId ? fmtUser(t.currentAssigneeId) : openTask?.roleCode ? `Equipo: ${roleName(openTask.roleCode)}` : "—"}</dd></div>
            <div><dt className="text-xs text-gray-500">Antigüedad</dt><dd className="font-medium">{daysSince(t.createdAt)} días{t.stageStartedAt && t.status === "EN_PROCESO" ? ` · etapa: ${daysSince(t.stageStartedAt)} d` : ""}</dd></div>
            <div><dt className="text-xs text-gray-500">Vencimiento de etapa</dt><dd className="flex items-center gap-2 font-medium"><SemaphoreDot startedAt={t.stageStartedAt} dueAt={t.stageDueAt} status={t.status} />{t.stageDueAt ? fmtDateTime(t.stageDueAt) : "—"}</dd></div>
          </dl>
        </div>
        {progress.length > 0 && (
          <ol className="mt-5 flex flex-wrap items-center gap-y-2 text-xs" aria-label="Progreso del circuito">
            {progress.map((p, i) => (
              <li key={p.key} className="flex items-center">
                <span className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium ${p.state === "done" ? "bg-emerald-50 text-emerald-700" : p.state === "current" ? "bg-brand-600 text-white" : p.state === "waiting" ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-500"}`}>
                  {p.state === "done" ? "✓" : p.state === "current" ? "●" : p.state === "waiting" ? "⏸" : "○"} {p.name}</span>
                {i < progress.length - 1 && <span className="mx-1 text-gray-300">→</span>}
              </li>))}
          </ol>)}
        {version && <p className="mt-2 text-[11px] text-gray-400">Circuito: versión {version.version} (conservada aunque el circuito se modifique luego)</p>}
      </div>

      {/* Acciones */}
      <div className="space-y-3">
        {pendingInfo && <RespondInfo ticketId={id} requestId={pendingInfo.id} question={pendingInfo.question} current={{ estimatedAmount: t.estimatedAmount ?? "", description: t.description, docRef: t.docNumber ? `${t.docPointOfSale}-${t.docNumber}` : "", withdrawal: t.withdrawal, withdrawalForbidden: reason.withdrawalRule === "NO_PERMITIDO" }} />}
        {task && actions.length > 0 && task.stageType === "LOGISTICA" && logi && <LogisticsForm ticketId={id} op={logi} items={items} defaultAddress={address ? `${address.street}, ${address.city ?? ""}` : undefined} />}
        {task && actions.includes("CONFIRMAR_RECEPCION") && <ReceptionForm ticketId={id} items={items.map((i) => ({ id: i.id, productCode: i.productCode, description: i.description, expected: i.qtyToReturn ?? i.qtyClaimed }))} warehouses={warehouses} suggested={reason.referenceWarehouse} />}
        {task && actions.includes("EMITIR_NC") && <BillingForm ticketId={id} companies={allCompanies} blockers={blockers} defaults={{ companyId: t.companyId, amount: t.estimatedAmount ?? "", currency: t.currency, reference: docLabel }} />}
        {task && task.stageType === "REFACTURACION" && actions.length > 0 && <RebillForm ticketId={id} />}
        {task && actions.length > 0 && <TaskActions ticketId={id} taskId={task.id} actions={task.stageType === "LOGISTICA" ? actions.filter((a) => a !== "COMPLETAR") : task.stageType === "REFACTURACION" ? actions.filter((a) => a !== "COMPLETAR") : actions} stageName={task.stageName} onBehalfOf={onBehalfOf ? fmtUser(onBehalfOf) : null} help={stageHelp} />}
        {t.status === "RECHAZADA" && t.requesterId === u.id && <CancelTicket ticketId={id} rejected />}
        {t.status === "BORRADOR" && t.requesterId === u.id && <div className="flex gap-2"><Link href={`/solicitudes/${id}/editar`} className="btn-primary">Editar y enviar borrador</Link></div>}
        {prior.length > 0 && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><b>Atención:</b> el mismo comprobante ya tiene NC registradas en otras solicitudes: {prior.map((p) => `${p.ticket} (NC ${p.letter} ${p.pos}-${p.nc}, ${fmtMoney(p.amount)})`).join("; ")}. Verifique que la mercadería o importes no hayan sido acreditados.</div>}
        {t.finalRejection && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-800"><b>Rechazo definitivo:</b> {t.finalRejectionReason}</div>}
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Section title="Información general">
            <dl className="dl">
              <div><dt>Fecha de creación</dt><dd>{fmtDateTime(t.createdAt)}</dd></div>
              <div><dt>Solicitante</dt><dd>{fmtUser(t.requesterId)}</dd></div>
              <div><dt>Origen</dt><dd>{ORIGINS[t.origin] ?? t.origin}</dd></div>
              <div><dt>Cliente / CUIT</dt><dd>{customer.businessName} · {customer.cuit}</dd></div>
              <div><dt>Vendedor asignado</dt><dd>{fmtUser(t.salespersonId)}</dd></div>
              <div><dt>Analista comercial</dt><dd>{fmtUser(t.analystId)}</dd></div>
              <div><dt>Sociedad</dt><dd>{company.code} — {company.name}</dd></div>
              <div><dt>Comprobante</dt><dd>{docLabel}{t.docDate ? ` · ${fmtDate(t.docDate)}` : ""}</dd></div>
              <div><dt>Retiro de mercadería</dt><dd>{t.withdrawal ? "Sí" : "No"}</dd></div>
              <div><dt>Alcance</dt><dd>{t.scope === "TOTAL" ? "Total" : "Parcial"}</dd></div>
              <div><dt>Importe estimado</dt><dd>{fmtMoney(t.estimatedAmount, t.currency)}</dd></div>
              <div><dt>Condición para emitir NC</dt><dd>{reason.billingCondition ?? "—"}</dd></div>
            </dl>
            <div className="mt-4"><div className="text-xs text-gray-500">Descripción del reclamo</div><p className="mt-1 whitespace-pre-wrap text-sm">{t.description}</p></div>
            {t.rebillDocument && <p className="mt-3 text-sm"><b>Refacturación:</b> {t.rebillDocument} ({fmtDate(t.rebillDate)})</p>}
            {t.cancelReason && <p className="mt-3 text-sm text-gray-600"><b>Cancelación:</b> {t.cancelReason}</p>}
          </Section>

          <Section title={`Artículos (${items.length})`}>
            {items.length ? <div className="overflow-x-auto"><table className="table"><thead><tr><th>Código</th><th>Descripción</th><th className="text-right">Facturada</th><th className="text-right">Reclamada</th><th className="text-right">A devolver</th><th className="text-right">Retirada</th><th className="text-right">Recibida</th>
              {itemFields.includes("unitPriceCorrect") && <><th className="text-right">Precio orig.</th><th className="text-right">Precio correcto</th></>}<th className="text-right">Importe NC</th><th>Lote / Almacén</th></tr></thead>
              <tbody>{items.map((i) => (<tr key={i.id}><td className="font-medium">{i.productCode}</td><td>{i.description}</td><td className="text-right">{fmtNumber(i.qtyInvoiced)}</td><td className="text-right">{fmtNumber(i.qtyClaimed)}</td>
                <td className="text-right">{fmtNumber(i.qtyToReturn)}</td><td className="text-right">{fmtNumber(i.qtyPickedUp)}</td>
                <td className={`text-right ${i.qtyReceived && Number(i.qtyReceived) < Number(i.qtyToReturn ?? i.qtyClaimed) ? "font-semibold text-amber-700" : ""}`}>{fmtNumber(i.qtyReceived)}</td>
                {itemFields.includes("unitPriceCorrect") && <><td className="text-right">{fmtMoney(i.unitPriceOriginal)}</td><td className="text-right">{fmtMoney(i.unitPriceCorrect)}</td></>}
                <td className="text-right">{fmtMoney(i.estimatedAmount)}</td><td className="text-xs">{[i.batch, i.warehouseCode].filter(Boolean).join(" · ") || "—"}</td></tr>))}</tbody></table></div>
              : <Empty>La solicitud corresponde a la totalidad del comprobante o no detalla artículos.</Empty>}
          </Section>

          {(logi || receipts.length > 0) && (
            <Section title="Logística y recepción">
              {logi && <dl className="dl"><div><dt>Estado logístico</dt><dd>{LOGISTICS_STATUS[logi.status]}</dd></div><div><dt>Responsable</dt><dd>{fmtUser(logi.responsibleId)}</dd></div>
                <div><dt>Requiere retiro</dt><dd>{logi.needsPickup ? "Sí" : "No"}</dd></div><div><dt>Dirección</dt><dd>{logi.address ?? "—"}</dd></div>
                <div><dt>Fecha programada</dt><dd>{fmtDate(logi.scheduledDate)}</dd></div><div><dt>Transporte</dt><dd>{logi.carrier ?? "—"}</dd></div>
                <div><dt>Retiro realizado</dt><dd>{fmtDate(logi.pickedUpAt)}</dd></div><div><dt>Recepción en fábrica</dt><dd>{fmtDate(logi.receivedAt)}</dd></div>
                <div><dt>Incidencias</dt><dd>{logi.incidents ?? "—"}</dd></div></dl>}
              {receipts.map((r) => <p key={r.id} className="mt-3 text-sm">Recepción {r.isPartial ? <b className="text-amber-700">PARCIAL</b> : "total"} · {r.hasStockMovement ? `almacén ${warehouses.find((w) => w.id === r.warehouseId)?.code ?? ""}` : "sin movimiento físico"} · {fmtDateTime(r.receivedAt)} · {fmtUser(r.receivedBy)}{r.notes ? ` · ${r.notes}` : ""}</p>)}
            </Section>)}

          <Section title="Conversación">
            <ul className="mb-4 space-y-3">
              {comments.map((c) => (
                <li key={c.id} className={`rounded-lg p-3 text-sm ${c.kind === "SOLICITUD_INFO" ? "bg-amber-50" : c.kind === "RESPUESTA_INFO" ? "bg-sky-50" : c.kind === "DECISION" ? "bg-brand-50/50" : "bg-gray-50"}`}>
                  <div className="mb-1 flex justify-between text-xs text-gray-500"><span className="font-medium text-gray-800">{c.authorId ? fmtUser(c.authorId) : "Sistema"} {c.kind !== "COMENTARIO" && <span className="badge ml-1 bg-white text-gray-600">{{ SOLICITUD_INFO: "Solicitud de información", RESPUESTA_INFO: "Respuesta", DECISION: "Decisión", SISTEMA: "Sistema" }[c.kind] ?? c.kind}</span>}</span><span>{fmtDateTime(c.createdAt)}</span></div>
                  <p className="whitespace-pre-wrap">{c.body.split(/(@[a-z0-9._-]+)/gi).map((part, i) => part.startsWith("@") ? <b key={i} className="text-brand-700">{part}</b> : part)}</p>
                </li>))}
              {!comments.length && <li className="muted">Sin comentarios.</li>}
            </ul>
            {can(u, "ticket.comment") && !t.isHistorical && <CommentBox ticketId={id} users={activeUsers.map((p) => ({ username: p.username, name: fullName(p) }))} />}
          </Section>

          <Section title="Línea de tiempo">
            <ol className="relative border-l border-gray-200 pl-5">
              {hist.map((h) => (
                <li key={h.id} className="mb-4"><span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" />
                  <div className="text-xs text-gray-500">{fmtDateTime(h.createdAt)} · {h.userId ? fmtUser(h.userId) : "Sistema"}</div>
                  <div className="text-sm">{h.description}</div></li>))}
            </ol>
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Participantes">
            <ul className="space-y-2 text-sm">
              <li><span className="text-xs text-gray-500">Solicitante</span><div className="font-medium">{fmtUser(t.requesterId)}</div></li>
              <li><span className="text-xs text-gray-500">Responsable actual</span><div className="font-medium">{t.currentAssigneeId ? fmtUser(t.currentAssigneeId) : openTask?.roleCode ? `Equipo: ${roleName(openTask.roleCode)}` : "—"}</div></li>
              <li><span className="text-xs text-gray-500">Aprobadores / validadores</span>{approvalRows.length ? approvalRows.map((a) => (
                <div key={a.id} className={a.invalidated ? "text-gray-400 line-through" : ""}>{fmtUser(a.approverId)} — <span className={a.decision === "APROBADA" ? "text-emerald-700" : "text-red-700"}>{a.decision.toLowerCase()}</span> ({fmtDate(a.createdAt)}){a.onBehalfOfId ? ` por delegación de ${fmtUser(a.onBehalfOfId)}` : ""}{a.invalidated ? " · invalidada" : ""}</div>)) : <div className="text-gray-500">—</div>}</li>
              <li><span className="text-xs text-gray-500">Responsables de etapas</span>{[...new Set(taskRows.map((x) => x.completedBy ?? x.assigneeId).filter(Boolean))].map((pid) => <div key={pid}>{fmtUser(pid)}</div>)}</li>
              <li><span className="text-xs text-gray-500">Observadores</span>{observers.length ? observers.map((o) => <div key={o.userId}>{fmtUser(o.userId)} {o.source === "AUTO" && <span className="text-xs text-gray-400">(automático)</span>}</div>) : <div className="text-gray-500">—</div>}</li>
            </ul>
            {(can(u, "ticket.observers") || t.requesterId === u.id) && !t.isHistorical && <AddObserver ticketId={id} users={activeUsers.filter((p) => !observers.some((o) => o.userId === p.id)).map((p) => ({ id: p.id, name: fullName(p) }))} />}
            {can(u, "task.reassign") && openTask && <AddObserver ticketId={id} reassign label="Reasignar tarea" users={activeUsers.map((p) => ({ id: p.id, name: fullName(p) }))} />}
          </Section>

          <Section title={`Documentación (${attachments.length})`}>
            {attachments.length ? <ul className="space-y-2 text-sm">{attachments.map((a) => (
              <li key={a.id}><a className="font-medium text-brand-700 hover:underline" href={`/api/attachments/${a.id}`}>{a.fileName}</a>
                <div className="text-xs text-gray-500">{ATTACHMENT_CATEGORIES[a.category] ?? a.category} · {(a.sizeBytes / 1024).toFixed(0)} KB · {fullName(person(a.uploadedBy))} · {fmtDate(a.createdAt)}</div></li>))}</ul> : <Empty>Sin adjuntos.</Empty>}
          </Section>

          <Section title="Documentos asociados">
            <ul className="space-y-2 text-sm">
              <li><span className="text-xs text-gray-500">Comprobante de origen</span><div>{docLabel}</div>
                {sourceLines.length > 0 && <div className="text-xs text-gray-500">{sourceLines.length} líneas · registrado en el sistema</div>}</li>
              {ncs.map((n) => <li key={n.nc.id}><span className="text-xs text-gray-500">Nota de crédito ({n.company})</span><div className="font-medium">{formatDoc({ docType: n.nc.docType, letter: n.nc.letter, pointOfSale: n.nc.pointOfSale, number: n.nc.number })}</div>
                <div className="text-xs text-gray-500">{fmtDate(n.nc.issueDate)} · {fmtMoney(n.nc.amount, n.nc.currency)}{n.nc.sapDocEntry ? ` · SAP ${n.nc.sapDocEntry}` : ""}{n.nc.pdfAttachmentId && <> · <a className="text-brand-700" href={`/api/attachments/${n.nc.pdfAttachmentId}`}>PDF</a></>}</div></li>)}
              {qc && <li><span className="text-xs text-gray-500">Caso de Control de Calidad</span><div><Link className="font-medium text-brand-700" href={`/calidad/${qc.id}`}>{qc.number}</Link> · {QUALITY_STATUS[qc.status]}</div></li>}
            </ul>
          </Section>

          {infoReqs.length > 0 && <Section title="Solicitudes de información">
            <ul className="space-y-2 text-sm">{infoReqs.map((r) => (<li key={r.id}><div className="font-medium">{r.question}</div><div className="text-xs text-gray-500">{fmtUser(r.requestedBy)} · {fmtDateTime(r.requestedAt)} · {r.status.toLowerCase()}</div>
              {r.response && <div className="mt-1 text-gray-700">↳ {r.response} <span className="text-xs text-gray-500">({fmtDateTime(r.respondedAt)})</span></div>}</li>))}</ul>
            <p className="mt-3 text-xs text-gray-500">Tiempo total de espera de información: {(t.infoWaitMs / 3600000).toFixed(1)} h (se registra por separado del tiempo de procesamiento interno).</p>
          </Section>}

          <Section title="Etapas ejecutadas">
            <ul className="space-y-2 text-xs">{taskRows.map((x) => (<li key={x.id} className="flex justify-between gap-2"><span><b>{x.stageName}</b> <span className="text-gray-500">({STAGE_TYPES[x.stageType as keyof typeof STAGE_TYPES]?.label})</span><br />{x.status.toLowerCase()}{x.outcome ? ` · ${x.outcome.toLowerCase()}` : ""}</span>
              <span className="text-right text-gray-500">{fmtDateTime(x.createdAt)}<br />{x.completedAt ? `→ ${fmtDateTime(x.completedAt)}` : x.dueAt ? `vence ${fmtDateTime(x.dueAt)}` : ""}</span></li>))}</ul>
          </Section>

          {!["COMPLETADA", "CANCELADA", "RECHAZADA"].includes(t.status) && !ncs.length && t.requesterId === u.id && <CancelTicket ticketId={id} />}
        </div>
      </div>
    </div>
  );
}
