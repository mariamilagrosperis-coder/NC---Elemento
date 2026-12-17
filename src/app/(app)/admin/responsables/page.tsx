import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { ConfigTable } from "@/components/admin-forms";
import { fullName } from "@/lib/format";

export default async function Page() {
  await requireUser("admin.config");
  const rows = await db.select().from(s.responsibles).orderBy(s.responsibles.key);
  const roles = await db.select().from(s.roles);
  const users = await db.select().from(s.users);
  return (
    <>
      <PageHeader title="Responsables y aprobadores" subtitle="Si se indica un usuario, la tarea se le asigna a esa persona; si no, a todo el equipo del rol. Los cambios aplican a las nuevas etapas que se inicien." />
      <ConfigTable kind="responsibles" allowCreate rows={rows.map((r) => ({ ...r, code: r.key }))} fields={[
        { key: "label", label: "Descripción" }, { key: "roleId", label: "Rol", type: "select", options: roles.map((r) => ({ value: r.id, label: r.name })) },
        { key: "userId", label: "Usuario específico", type: "select", options: users.filter((u) => u.isActive).map((u) => ({ value: u.id, label: fullName(u) })) },
        { key: "referenceNote", label: "Referencia / nota", width: "max-w-xs" },
      ]} />
    </>
  );
}
