import { eq } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { UsersAdmin } from "@/components/admin-forms";
import { fmtDateTime } from "@/lib/format";

export default async function Page() {
  await requireUser("admin.users");
  const users = await db.select().from(s.users).orderBy(s.users.lastName);
  const ur = await db.select({ userId: s.userRoles.userId, code: s.roles.code }).from(s.userRoles).innerJoin(s.roles, eq(s.roles.id, s.userRoles.roleId));
  const roles = await db.select().from(s.roles).orderBy(s.roles.name);
  const depts = await db.select().from(s.departments);
  return (
    <>
      <PageHeader title="Usuarios" subtitle="No existe registro público: los usuarios se crean aquí. Las contraseñas se almacenan con hash bcrypt. Preparado para Microsoft Entra ID (campo external_id)." />
      <UsersAdmin roles={roles} departments={depts} users={users.map((u) => ({ id: u.id, username: u.username, email: u.email, firstName: u.firstName, lastName: u.lastName, departmentId: u.departmentId,
        position: u.position, managerId: u.managerId, roles: ur.filter((x) => x.userId === u.id).map((x) => x.code), isActive: u.isActive, isLocked: u.isLocked, isDemo: u.isDemo, lastLoginAt: u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : null }))} />
    </>
  );
}
