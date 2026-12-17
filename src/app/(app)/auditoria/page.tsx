import { and, desc, eq, ilike, or } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader, Section } from "@/components/ui/basic";
import { fmtDateTime, fullName } from "@/lib/format";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string }> }) {
  await requireUser("audit.view");
  const { q, tab = "cambios" } = await searchParams;
  const users = await db.select().from(s.users);
  const name = (id?: string | null) => (id ? fullName(users.find((u) => u.id === id)) : "Sistema");
  const audits = tab === "cambios" ? await db.select().from(s.auditLogs).where(q ? or(ilike(s.auditLogs.action, `%${q}%`), ilike(s.auditLogs.entity, `%${q}%`), ilike(s.auditLogs.entityId, `%${q}%`)) : undefined).orderBy(desc(s.auditLogs.createdAt)).limit(300) : [];
  const access = tab === "accesos" ? await db.select().from(s.accessLogs).where(q ? ilike(s.accessLogs.username, `%${q}%`) : undefined).orderBy(desc(s.accessLogs.createdAt)).limit(300) : [];
  const mails = tab === "correo" ? await db.select().from(s.notificationQueue).orderBy(desc(s.notificationQueue.createdAt)).limit(200) : [];
  const js = (v: unknown) => (v == null ? "" : JSON.stringify(v).slice(0, 300));
  return (
    <>
      <PageHeader title="Auditoría" subtitle="Registros inmutables: los usuarios operativos no pueden eliminar el historial ni modificar aprobaciones (restricción a nivel de base de datos)." />
      <form className="mb-4 flex flex-wrap gap-2"><input type="hidden" name="tab" value={tab} /><input name="q" defaultValue={q} className="input max-w-xs" placeholder="Filtrar" /><button className="btn-secondary">Filtrar</button>
        {[["cambios", "Cambios"], ["accesos", "Accesos"], ["correo", "Cola de correo"]].map(([k, l]) => <a key={k} href={`?tab=${k}`} className={k === tab ? "btn-primary" : "btn-ghost"}>{l}</a>)}</form>
      <Section title={tab === "cambios" ? "Registro de cambios" : tab === "accesos" ? "Registro de accesos" : "Cola de correo (envíos, reintentos y errores)"}>
        <div className="overflow-x-auto">
          {tab === "cambios" && <table className="table text-xs"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Entidad</th><th>Valor anterior</th><th>Valor nuevo</th><th>Justificación</th></tr></thead>
            <tbody>{audits.map((a) => <tr key={a.id}><td className="whitespace-nowrap">{fmtDateTime(a.createdAt)}</td><td>{name(a.userId)}</td><td>{a.action}</td><td>{a.entity}<div className="text-gray-400">{a.entityId?.slice(0, 8)}</div></td>
              <td className="max-w-xs break-all font-mono">{js(a.oldValue)}</td><td className="max-w-xs break-all font-mono">{js(a.newValue)}</td><td>{a.justification}</td></tr>)}</tbody></table>}
          {tab === "accesos" && <table className="table text-xs"><thead><tr><th>Fecha</th><th>Usuario</th><th>Evento</th><th>IP</th><th>Detalle</th></tr></thead>
            <tbody>{access.map((a) => <tr key={a.id}><td>{fmtDateTime(a.createdAt)}</td><td>{a.username}</td><td>{a.event}</td><td>{a.ip}</td><td>{a.detail}</td></tr>)}</tbody></table>}
          {tab === "correo" && <table className="table text-xs"><thead><tr><th>Fecha</th><th>Para</th><th>Asunto</th><th>Estado</th><th>Intentos</th><th>Error</th></tr></thead>
            <tbody>{mails.map((m) => <tr key={m.id}><td>{fmtDateTime(m.createdAt)}</td><td>{m.toAddress}</td><td>{m.subject}</td><td>{m.status}</td><td>{m.attempts}</td><td className="text-red-700">{m.lastError}</td></tr>)}</tbody></table>}
        </div>
      </Section>
    </>
  );
}
