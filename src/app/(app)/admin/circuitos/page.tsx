import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { fmtDate } from "@/lib/format";

export default async function Page() {
  await requireUser("workflow.design", "workflow.publish");
  const wfs = await db.select({ w: s.workflows, reasons: sql<string>`(select string_agg(code || ' ' || name, ', ') from credit_note_reasons r where r.workflow_id = workflows.id)`,
    open: sql<number>`(select count(*) from tickets t join workflow_versions v on v.id = t.workflow_version_id where v.workflow_id = workflows.id and t.status in ('EN_PROCESO','PENDIENTE_INFORMACION'))` }).from(s.workflows).orderBy(s.workflows.name);
  const versions = await db.select().from(s.workflowVersions).orderBy(desc(s.workflowVersions.version));
  return (
    <>
      <PageHeader title="Configuración de circuitos" subtitle="Cada ticket conserva la versión con la que se inició. Publicar una versión nueva solo afecta a las solicitudes futuras." />
      <div className="card overflow-x-auto"><table className="table"><thead><tr><th>Circuito</th><th>Motivos asociados</th><th>Versión publicada</th><th>Borrador</th><th className="text-right">Tickets en curso</th><th></th></tr></thead>
        <tbody>{wfs.map(({ w, reasons, open }) => {
          const pub = versions.find((v) => v.workflowId === w.id && v.status === "PUBLICADA");
          const draft = versions.find((v) => v.workflowId === w.id && v.status === "BORRADOR");
          return <tr key={w.id}><td className="font-medium">{w.name}<div className="text-xs text-gray-500">{w.code}</div></td><td className="max-w-xs text-xs">{reasons ?? "—"}</td>
            <td>{pub ? <span className="badge bg-emerald-50 text-emerald-700">v{pub.version} · {fmtDate(pub.publishedAt)}</span> : <span className="badge bg-amber-50 text-amber-800">Sin publicar</span>}</td>
            <td>{draft ? <span className="badge bg-sky-50 text-sky-700">v{draft.version}</span> : "—"}</td><td className="text-right">{open}</td>
            <td><Link className="btn-secondary btn-sm" href={`/admin/circuitos/${w.id}`}>Abrir editor</Link></td></tr>;
        })}</tbody></table></div>
    </>
  );
}
