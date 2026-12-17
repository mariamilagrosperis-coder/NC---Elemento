import { requireUser } from "@/server/auth/session";
import { dashboardMetrics, type TicketFilters as F } from "@/server/services/queries";
import { PageHeader, Kpi, Section } from "@/components/ui/basic";
import { TicketFilters } from "@/components/ticket-filters";
import { HBar, MonthlyLine } from "@/components/charts";
import { fmtMoney, fmtNumber } from "@/lib/format";
import { TICKET_STATUS } from "@/lib/constants";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireUser("dashboard.view");
  const p = await searchParams;
  const m = await dashboardMetrics(u, p as F);
  const k = m.kpi as Record<string, number | null>;
  const qs = (extra: Record<string, string>) => "/solicitudes?" + new URLSearchParams({ ...(Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Record<string, string>), ...extra }).toString();
  return (
    <>
      <PageHeader title="Dashboard gerencial" subtitle="Indicadores calculados sobre las solicitudes visibles para tu perfil. Hacé clic en un indicador o barra para ver el detalle." />
      <TicketFilters params={p} action="/dashboard" />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Kpi label="Total de solicitudes" value={k.total} href={qs({})} />
        <Kpi label="Abiertas" value={k.abiertas} href={qs({ status: "ABIERTAS" })} />
        <Kpi label="En proceso" value={k.enProceso} href={qs({ status: "EN_PROCESO" })} />
        <Kpi label="Pendientes de información" value={k.pendInfo} href={qs({ status: "PENDIENTE_INFORMACION" })} />
        <Kpi label="Completadas" value={k.completadas} href={qs({ status: "COMPLETADA" })} tone="green" />
        <Kpi label="Rechazadas" value={k.rechazadas} />
        <Kpi label="Canceladas" value={k.canceladas} href={qs({ status: "CANCELADA" })} />
        <Kpi label="Vencidas" value={k.vencidas} href={qs({ overdue: "1" })} tone={k.vencidas ? "red" : "green"} />
        <Kpi label="Próximas a vencer (24 h)" value={k.proximas} tone={k.proximas ? "amber" : undefined} />
        <Kpi label="Cumplimiento de SLA" value={k.slaPct == null ? "—" : `${k.slaPct} %`} hint="Etapas cerradas dentro del plazo" />
        <Kpi label="Tiempo promedio de resolución" value={k.avgResolutionDays == null ? "—" : `${fmtNumber(k.avgResolutionDays, 1)} días`} />
        <Kpi label="Espera promedio de información" value={`${fmtNumber(k.avgInfoWaitDays ?? 0, 2)} días`} />
        <Kpi label="Importe solicitado" value={fmtMoney(k.importeSolicitado)} />
        <Kpi label="Importe aprobado" value={fmtMoney(k.importeAprobado)} />
        <Kpi label="Importe emitido (NC)" value={fmtMoney(k.importeEmitido)} tone="green" />
        <Kpi label="Pendiente de emisión" value={fmtMoney(k.importePendiente)} tone="amber" />
        <Kpi label="Mercadería reclamada / recibida" value={`${fmtNumber(k.qtyClaimed)} / ${fmtNumber(k.qtyReceived)}`} hint="pares" />
        <Kpi label="Casos de Calidad abiertos" value={m.quality.open} hint={`${m.quality.total} totales · ${m.quality.overdueActions} acciones vencidas`} href="/calidad" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Section title="Evolución mensual (solicitudes creadas)"><MonthlyLine data={m.monthly} /></Section>
        <Section title="Ranking de motivos"><HBar data={m.byReason} link={{ base: qs({}), param: "reasonId" }} /></Section>
        <Section title="Ranking de clientes"><HBar data={m.byCustomer} link={{ base: qs({}), param: "customerId" }} /></Section>
        <Section title="Importe solicitado por sociedad"><HBar data={m.byCompany} metric="amount" link={{ base: qs({}), param: "companyId" }} /></Section>
        <Section title="Solicitudes por vendedor"><HBar data={m.bySalesperson} /></Section>
        <Section title="Solicitudes por sector solicitante"><HBar data={m.byDepartment} link={{ base: qs({}), param: "departmentId" }} /></Section>
        <Section title="Pendientes por responsable"><HBar data={m.pendingByAssignee.map((x) => ({ ...x, amount: 0 }))} /></Section>
        <Section title="Antigüedad de solicitudes abiertas"><HBar data={m.aging.map((a) => ({ label: a.bucket, n: Number(a.n) }))} /></Section>
        <Section title="Estados"><HBar data={m.byStatus.map((x) => ({ ...x, label: TICKET_STATUS[x.label]?.label ?? x.label }))} link={{ base: qs({}), param: "status" }} /></Section>
        <Section title="Artículos más reclamados"><HBar data={m.byProduct.map((x) => ({ label: x.label, n: Number(x.n), amount: 0 }))} /></Section>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Section title="Cuellos de botella por etapa">
          <table className="table"><thead><tr><th>Etapa</th><th className="text-right">Ejecuciones</th><th className="text-right">En curso</th><th className="text-right">Promedio (h, sin espera de info)</th></tr></thead>
            <tbody>{m.bottlenecks.map((b) => <tr key={b.stage}><td>{b.stage}</td><td className="text-right">{b.n}</td><td className="text-right">{b.open}</td><td className="text-right font-medium">{fmtNumber(b.avgHours, 1)}</td></tr>)}</tbody></table>
        </Section>
        <div className="space-y-6">
          <Section title="Reincidencia de reclamos (cliente + motivo)">
            {m.recurrence.length ? <ul className="space-y-1 text-sm">{m.recurrence.map((r) => <li key={r.label} className="flex justify-between"><span>{r.label}</span><b>{r.n}</b></li>)}</ul> : <p className="muted">Sin reincidencias.</p>}
          </Section>
          <Section title="Diferencias entre importe solicitado y emitido">
            {m.amountDiff.length ? <table className="table"><thead><tr><th>Ticket</th><th className="text-right">Solicitado</th><th className="text-right">Emitido</th></tr></thead>
              <tbody>{m.amountDiff.map((a) => <tr key={a.number}><td>{a.number}</td><td className="text-right">{fmtMoney(a.requested)}</td><td className="text-right">{fmtMoney(a.issued)}</td></tr>)}</tbody></table> : <p className="muted">Sin diferencias.</p>}
          </Section>
        </div>
      </div>
    </>
  );
}
