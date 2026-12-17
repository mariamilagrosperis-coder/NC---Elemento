import Link from "next/link";
import { and, desc, eq, isNull } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { notifications } from "@/server/db/schema";
import { markNotificationsAction } from "@/app/actions/tickets";
import { PageHeader, Empty } from "@/components/ui/basic";
import { fmtDateTime } from "@/lib/format";

export default async function Page({ searchParams }: { searchParams: Promise<{ unread?: string }> }) {
  const u = await requireUser();
  const { unread } = await searchParams;
  const rows = await db.select().from(notifications).where(and(eq(notifications.userId, u.id), unread ? isNull(notifications.readAt) : undefined)).orderBy(desc(notifications.createdAt)).limit(200);
  return (
    <>
      <PageHeader title="Notificaciones" actions={<>
        <Link href={unread ? "/notificaciones" : "/notificaciones?unread=1"} className="btn-secondary">{unread ? "Ver todas" : "Solo no leídas"}</Link>
        <form action={markNotificationsAction}><button className="btn-primary">Marcar todas como leídas</button></form></>} />
      {rows.length ? <ul className="card divide-y divide-gray-100">{rows.map((n) => (
        <li key={n.id} className={`flex items-start gap-3 px-5 py-3 ${n.readAt ? "" : "bg-brand-50/40"}`}>
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? "bg-gray-300" : "bg-brand-600"}`} />
          <div className="min-w-0 flex-1"><Link href={n.link ?? "#"} className="text-sm font-medium text-gray-900 hover:text-brand-700">{n.title}</Link>
            <p className="text-sm text-gray-600">{n.body}</p><p className="text-xs text-gray-400">{fmtDateTime(n.createdAt)}</p></div>
          {!n.readAt && <form action={markNotificationsAction}><input type="hidden" name="id" value={n.id} /><button className="btn-ghost btn-sm">Marcar leída</button></form>}
        </li>))}</ul> : <Empty>No hay notificaciones.</Empty>}
    </>
  );
}
