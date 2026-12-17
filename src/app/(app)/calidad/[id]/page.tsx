import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader, Section } from "@/components/ui/basic";
import { QualityForm, CorrectiveActions } from "@/components/quality-forms";
import { QUALITY_STATUS } from "@/lib/constants";
import { fmtDate, fmtNumber, fullName } from "@/lib/format";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("quality.manage", "quality.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [q] = await db.select().from(s.qualityCases).where(eq(s.qualityCases.id, id));
  if (!q) notFound();
  const [t] = await db.select().from(s.tickets).where(eq(s.tickets.id, q.ticketId));
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, q.customerId));
  const photos = await db.select().from(s.ticketAttachments).where(eq(s.ticketAttachments.ticketId, q.ticketId));
  const acts = await db.select().from(s.correctiveActions).where(eq(s.correctiveActions.qualityCaseId, id)).orderBy(asc(s.correctiveActions.createdAt));
  const users = (await db.select().from(s.users).where(eq(s.users.isActive, true))).map((x) => ({ id: x.id, name: fullName(x) }));
  return (
    <>
      <PageHeader title={`Caso de Calidad ${q.number}`} subtitle={<>Vinculado a <Link className="text-brand-700" href={`/solicitudes/${t.id}`}>{t.number}</Link> · {c.businessName} · {QUALITY_STATUS[q.status]}</>} />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Section title="Análisis">{can(u, "quality.manage") ? <QualityForm qc={q} users={users} /> : <p className="text-sm">{q.rootCause ?? "Sin análisis registrado."}</p>}</Section>
          <Section title="Acciones correctivas y preventivas">
            <CorrectiveActions caseId={id} closed={q.status === "CERRADO" || !can(u, "quality.manage")} users={users}
              actions={acts.map((a) => ({ ...a, responsible: users.find((x) => x.id === a.responsibleId)?.name ?? "—", dueDate: a.dueDate ? fmtDate(a.dueDate) : null }))} />
            <p className="hint mt-3">Intervienen Calidad, Logística, Compras, Producción y Comercial según corresponda.</p>
          </Section>
        </div>
        <div className="space-y-6">
          <Section title="Datos del reclamo">
            <dl className="space-y-2 text-sm"><div><dt className="text-xs text-gray-500">Artículos</dt><dd>{q.productCodes}</dd></div><div><dt className="text-xs text-gray-500">Descripción</dt><dd>{q.description}</dd></div>
              <div><dt className="text-xs text-gray-500">Cantidad reclamada / recibida</dt><dd>{fmtNumber(q.qtyClaimed)} / {fmtNumber(q.qtyReceived)}</dd></div>
              <div><dt className="text-xs text-gray-500">Fecha de apertura</dt><dd>{fmtDate(q.createdAt)}</dd></div><div><dt className="text-xs text-gray-500">Fecha de cierre</dt><dd>{fmtDate(q.closedAt)}</dd></div></dl>
          </Section>
          <Section title="Fotografías y evidencia">{photos.length ? <ul className="space-y-1 text-sm">{photos.map((p) => <li key={p.id}><a className="text-brand-700" href={`/api/attachments/${p.id}`}>{p.fileName}</a></li>)}</ul> : <p className="muted">Sin archivos.</p>}</Section>
        </div>
      </div>
    </>
  );
}
