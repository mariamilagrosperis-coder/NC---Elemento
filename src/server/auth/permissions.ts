import { eq, inArray, sql, and, or, type SQL } from "drizzle-orm";
import { db, type Tx } from "../db";
import { users, userRoles, roles, rolePermissions, permissions, userPermissions, tickets } from "../db/schema";
import { ForbiddenError } from "../services/errors";

export type CurrentUser = {
  id: string; username: string; email: string; firstName: string; lastName: string;
  departmentId: string | null; managerId: string | null; mustChangePassword: boolean;
  roles: string[]; permissions: string[];
};

export async function loadUserContext(userId: string, tx: Tx = db): Promise<CurrentUser | null> {
  const [u] = await tx.select().from(users).where(eq(users.id, userId));
  if (!u || !u.isActive) return null;
  const r = await tx.select({ code: roles.code, id: roles.id }).from(userRoles).innerJoin(roles, eq(roles.id, userRoles.roleId)).where(eq(userRoles.userId, userId));
  const roleIds = r.map((x) => x.id);
  const rp = roleIds.length
    ? await tx.selectDistinct({ code: permissions.code }).from(rolePermissions).innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId)).where(inArray(rolePermissions.roleId, roleIds))
    : [];
  const up = await tx.select({ code: permissions.code }).from(userPermissions).innerJoin(permissions, eq(permissions.id, userPermissions.permissionId)).where(eq(userPermissions.userId, userId));
  return {
    id: u.id, username: u.username, email: u.email, firstName: u.firstName, lastName: u.lastName,
    departmentId: u.departmentId, managerId: u.managerId, mustChangePassword: u.mustChangePassword,
    roles: r.map((x) => x.code), permissions: [...new Set([...rp, ...up].map((p) => p.code))],
  };
}

export const can = (u: CurrentUser | null | undefined, perm: string) => !!u && u.permissions.includes(perm);
export const canAny = (u: CurrentUser | null | undefined, ...perms: string[]) => perms.some((p) => can(u, p));
export function assertCan(u: CurrentUser, ...perms: string[]) {
  if (!canAny(u, ...perms)) throw new ForbiddenError();
}

/** Filtro SQL de visibilidad de tickets según permisos (se aplica en TODAS las consultas de tickets). */
export function ticketVisibility(u: CurrentUser): SQL | undefined {
  if (can(u, "ticket.view.all")) return undefined;
  const conds: SQL[] = [
    eq(tickets.requesterId, u.id),
    sql`exists (select 1 from ticket_observers o where o.ticket_id = ${tickets.id} and o.user_id = ${u.id})`,
    sql`exists (select 1 from tasks t where t.ticket_id = ${tickets.id} and (t.assignee_id = ${u.id} or (t.assignee_id is null and t.role_code = any(${pgArray(u.roles)}))))`,
    sql`exists (select 1 from information_requests ir where ir.ticket_id = ${tickets.id} and ir.requested_to = ${u.id})`,
    sql`exists (select 1 from delegations d join tasks t on t.assignee_id = d.from_user_id where t.ticket_id = ${tickets.id} and d.to_user_id = ${u.id} and d.is_active and current_date between d.starts_at and d.ends_at)`,
  ];
  if (can(u, "ticket.view.customers"))
    conds.push(sql`exists (select 1 from customer_assignments ca where ca.customer_id = ${tickets.customerId} and ca.user_id = ${u.id})`);
  if (can(u, "ticket.view.department") && u.departmentId)
    conds.push(eq(tickets.requesterDepartmentId, u.departmentId));
  return or(...conds);
}
function pgArray(a: string[]) {
  return sql`ARRAY[${sql.join(a.length ? a.map((x) => sql`${x}`) : [sql`''`], sql`, `)}]::text[]`;
}

export async function assertCanViewTicket(u: CurrentUser, ticketId: string, tx: Tx = db) {
  const vis = ticketVisibility(u);
  const [row] = await tx.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.id, ticketId), vis));
  if (!row) throw new ForbiddenError("La solicitud no existe o no tiene permisos para verla.");
}
