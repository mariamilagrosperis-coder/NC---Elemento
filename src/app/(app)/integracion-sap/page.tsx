import { desc } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { erp } from "@/server/integrations/sap";
import { PageHeader, Section } from "@/components/ui/basic";
import { SapPanel } from "@/components/sap-panel";
import { fmtDateTime } from "@/lib/format";

const TABLES = [["Socios de negocio", "OCRD"], ["Direcciones", "CRD1"], ["Artículos", "OITM"], ["Vendedores", "OSLP"], ["Órdenes de venta", "ORDR / RDR1"], ["Entregas", "ODLN / DLN1"], ["Facturas", "OINV / INV1"],
  ["Notas de crédito", "ORIN / RIN1"], ["Devoluciones", "ORDN / RDN1"], ["Almacenes", "OWHS"], ["Stock por almacén", "OITW"], ["Lotes", "OBTN"]];

export default async function Page() {
  await requireUser("integration.manage");
  const jobs = await db.select().from(s.integrationJobs).orderBy(desc(s.integrationJobs.createdAt)).limit(30);
  const logs = await db.select().from(s.integrationLogs).orderBy(desc(s.integrationLogs.createdAt)).limit(30);
  const provider = erp().name;
  return (
    <>
      <PageHeader title="Integración SAP Business One HANA" subtitle={`Proveedor activo: ${provider}. Escritura en SAP: ${process.env.SAP_ALLOW_WRITE === "true" ? "HABILITADA" : "deshabilitada"}. La aplicación funciona aunque SAP no esté conectado.`} />
      <div className="grid gap-6 xl:grid-cols-3">
        <Section title="Prueba de consulta (Fase 3)" className="xl:col-span-2"><SapPanel /></Section>
        <Section title="Etapas de integración">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li><b>Fase 1 (actual):</b> funcionamiento independiente, maestros importados, NC emitidas manualmente en SAP y registradas aquí.</li>
            <li><b>Fase 3 — consulta:</b> Service Layer por sociedad (STS / RIAG), solo lectura con usuario de integración de permisos mínimos.</li>
            <li><b>Fase 4 — transaccional:</b> borradores de NC y devoluciones, con autorización expresa, idempotencia y conciliación. Hoy bloqueado.</li>
          </ol>
          <p className="mt-3 text-xs text-gray-500">Credenciales: solo en variables de entorno del backend. SAP HANA nunca se expone a internet ni se escribe directo en tablas.</p>
        </Section>
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Section title="Modelo de referencia SAP"><table className="table text-xs"><tbody>{TABLES.map(([a, b]) => <tr key={b}><td>{a}</td><td className="font-mono">{b}</td></tr>)}</tbody></table></Section>
        <Section title="Trabajos de integración" className="xl:col-span-2">
          <table className="table text-xs"><thead><tr><th>Fecha</th><th>Operación</th><th>Sociedad</th><th>Estado</th><th>Intentos</th><th>Error</th></tr></thead>
            <tbody>{jobs.map((j) => <tr key={j.id}><td>{fmtDateTime(j.createdAt)}</td><td>{j.operation}</td><td>{j.companyCode}</td><td>{j.status}</td><td>{j.attempts}</td><td className="text-red-700">{j.error}</td></tr>)}
              {!jobs.length && <tr><td colSpan={6} className="text-center text-gray-500">Sin trabajos.</td></tr>}</tbody></table>
          <div className="mt-4 text-xs font-semibold">Logs</div>
          <ul className="mt-1 space-y-1 text-xs">{logs.map((l) => <li key={l.id} className={l.level === "ERROR" ? "text-red-700" : "text-gray-600"}>{fmtDateTime(l.createdAt)} · {l.level} · {l.message}</li>)}</ul>
        </Section>
      </div>
    </>
  );
}
