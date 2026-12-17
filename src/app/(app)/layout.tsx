import { and, count, eq, isNull } from "drizzle-orm";
import { Shell } from "@/components/sidebar";
import { requireUser } from "@/server/auth/session";
import { visibleNav } from "@/lib/nav";
import { db } from "@/server/db";
import { notifications, roles } from "@/server/db/schema";
import { ROLES } from "@/server/seed/catalog";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const [{ n }] = await db.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, u.id), isNull(notifications.readAt)));
  const roleNames = u.roles.map((r) => ROLES.find((x) => x.code === r)?.name ?? r).join(", ");
  return <Shell nav={visibleNav(u.permissions)} user={{ name: `${u.firstName} ${u.lastName}`, roles: roleNames }} unread={Number(n)}>{children}</Shell>;
}
