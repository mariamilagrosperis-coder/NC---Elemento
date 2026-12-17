import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { ConfigTable } from "@/components/admin-forms";

export default async function Page() {
  await requireUser("admin.config");
  const rows = await db.select().from(s.notificationTemplates).orderBy(s.notificationTemplates.event);
  return <><PageHeader title="Plantillas de notificación" subtitle="Variables: {{number}}, {{stage}}, {{customer}}, {{reason}}, {{comment}}, {{actor}}. El asunto del correo se antepone con [Elemento | NC-AAAA-NNNNNN]." />
    <ConfigTable kind="templates" rows={rows.map((r) => ({ ...r, code: r.event }))} fields={[{ key: "subject", label: "Asunto" }, { key: "body", label: "Texto", type: "textarea" }, { key: "inAppEnabled", label: "Interna", type: "bool" }, { key: "emailEnabled", label: "Correo", type: "bool" }]} /></>;
}
