import { asc } from "drizzle-orm";
import { db } from "@/server/db";
import { creditNoteReasons, companies, departments } from "@/server/db/schema";
import { TICKET_STATUS } from "@/lib/constants";

export async function TicketFilters({ params, action, extra, exportable }: { params: Record<string, string | undefined>; action: string; extra?: React.ReactNode; exportable?: boolean }) {
  const reasons = await db.select().from(creditNoteReasons).orderBy(asc(creditNoteReasons.sortOrder));
  const comps = await db.select().from(companies);
  const depts = await db.select().from(departments);
  const qs = new URLSearchParams(Object.entries(params).filter(([k, v]) => v && k !== "page") as [string, string][]).toString();
  return (
    <form action={action} className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-4 xl:grid-cols-8">
      {params.scope && <input type="hidden" name="scope" value={params.scope} />}
      <div className="col-span-2"><label className="label">Buscar</label><input name="q" defaultValue={params.q} className="input" placeholder="Ticket, cliente, comprobante, texto…" /></div>
      <div><label className="label">Estado</label><select name="status" defaultValue={params.status ?? ""} className="input"><option value="">Todos</option><option value="ABIERTAS">Abiertas</option>
        {Object.entries(TICKET_STATUS).filter(([k]) => k !== "HISTORICO").map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
      <div><label className="label">Motivo</label><select name="reasonId" defaultValue={params.reasonId ?? ""} className="input"><option value="">Todos</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.code} {r.name.replace("NC ", "")}</option>)}</select></div>
      <div><label className="label">Sociedad</label><select name="companyId" defaultValue={params.companyId ?? ""} className="input"><option value="">Todas</option>{comps.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></div>
      <div><label className="label">Sector</label><select name="departmentId" defaultValue={params.departmentId ?? ""} className="input"><option value="">Todos</option>{depts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div><label className="label">Desde</label><input type="date" name="from" defaultValue={params.from} className="input" /></div>
      <div><label className="label">Hasta</label><input type="date" name="to" defaultValue={params.to} className="input" /></div>
      <div className="col-span-2 flex flex-wrap items-end gap-3 md:col-span-4 xl:col-span-8">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="overdue" value="1" defaultChecked={params.overdue === "1"} /> Solo vencidas</label>
        <select name="sort" defaultValue={params.sort ?? ""} className="input w-auto"><option value="">Más recientes</option><option value="antiguedad">Más antiguas</option><option value="vencimiento">Próximo vencimiento</option></select>
        {extra}
        <button className="btn-primary">Filtrar</button>
        <a href={action + (params.scope ? `?scope=${params.scope}` : "")} className="btn-ghost">Limpiar</a>
        {exportable && <span className="ml-auto flex gap-2"><a className="btn-secondary" href={`/api/export?format=xlsx&${qs}`}>Exportar Excel</a><a className="btn-secondary" href={`/api/export?format=csv&${qs}`}>CSV</a></span>}
      </div>
    </form>
  );
}
