import Link from "next/link";
import { asc, count, eq, ilike, or, sql } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";

export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const u = await requireUser("customers.view");
  const { q } = await searchParams;
  const like = `%${q ?? ""}%`;
  const rows = await db.select({ c: s.customers, tickets: sql<number>`(select count(*) from tickets t where t.customer_id = customers.id and t.status <> 'BORRADOR')`,
    vendor: sql<string>`(select u.first_name || ' ' || u.last_name from customer_assignments ca join users u on u.id = ca.user_id where ca.customer_id = customers.id and ca.kind = 'VENDEDOR' limit 1)` })
    .from(s.customers).where(q ? or(ilike(s.customers.businessName, like), ilike(s.customers.code, like), ilike(s.customers.cuit, like)) : undefined).orderBy(asc(s.customers.businessName)).limit(200);
  return (
    <>
      <PageHeader title="Clientes" subtitle="Maestro local de clientes (preparado para sincronizar con SAP: OCRD / CRD1)." actions={can(u, "customers.manage") && <Link className="btn-secondary" href="/admin/importaciones?tipo=clientes">Importar clientes</Link>} />
      <form className="mb-4 flex gap-2"><input name="q" defaultValue={q} className="input max-w-md" placeholder="Código, razón social o CUIT" /><button className="btn-secondary">Buscar</button></form>
      <div className="card overflow-x-auto"><table className="table"><thead><tr><th>Código</th><th>Razón social</th><th>CUIT</th><th>Vendedor</th><th>Origen</th><th className="text-right">Solicitudes</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.c.id}><td className="font-medium"><Link className="text-brand-700" href={`/clientes/${r.c.id}`}>{r.c.code}</Link></td><td>{r.c.businessName}</td><td>{r.c.cuit}</td><td>{r.vendor ?? "—"}</td><td className="text-xs">{r.c.source}</td><td className="text-right">{r.tickets}</td></tr>)}</tbody></table></div>
    </>
  );
}
