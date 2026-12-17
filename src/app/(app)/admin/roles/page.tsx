import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { RoleMatrix } from "@/components/admin-forms";

export default async function Page() {
  await requireUser("admin.roles");
  const roles = await db.select().from(s.roles).orderBy(s.roles.name);
  const perms = await db.select().from(s.permissions).orderBy(s.permissions.module, s.permissions.code);
  const rp = await db.select().from(s.rolePermissions);
  return <><PageHeader title="Roles y permisos" subtitle="Los cambios aplican en el próximo request de cada usuario. El menú muestra solo los módulos permitidos." />
    <RoleMatrix roles={roles} permissions={perms} matrix={rp.map((x) => `${x.roleId}:${x.permissionId}`)} /></>;
}
