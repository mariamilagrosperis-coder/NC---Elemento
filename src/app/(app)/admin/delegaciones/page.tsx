import { desc } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { DelegationForm } from "@/components/admin-forms";
import { fullName, fmtDate } from "@/lib/format";

export default async function Page() {
  await requireUser("admin.users");
  const users = await db.select().from(s.users);
  const d = await db.select().from(s.delegations).orderBy(desc(s.delegations.createdAt));
  const n = (id: string) => fullName(users.find((u) => u.id === id));
  return <><PageHeader title="Delegaciones de aprobación" subtitle="Durante el período, el delegado puede actuar sobre las tareas del titular. Las aprobaciones registran «por delegación de…»." />
    <DelegationForm canChooseFrom users={users.filter((u) => u.isActive).map((u) => ({ id: u.id, name: fullName(u) }))} delegations={d.map((x) => ({ id: x.id, from: n(x.fromUserId), to: n(x.toUserId), startsAt: fmtDate(x.startsAt), endsAt: fmtDate(x.endsAt), reason: x.reason, isActive: x.isActive }))} /></>;
}
