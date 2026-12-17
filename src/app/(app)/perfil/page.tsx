import { desc, eq, or } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader, Section } from "@/components/ui/basic";
import { ChangePasswordForm } from "@/components/auth-forms";
import { DelegationForm } from "@/components/admin-forms";
import { fullName, fmtDate } from "@/lib/format";

export default async function Page() {
  const u = await requireUser();
  const users = await db.select().from(s.users);
  const d = await db.select().from(s.delegations).where(or(eq(s.delegations.fromUserId, u.id), eq(s.delegations.toUserId, u.id))).orderBy(desc(s.delegations.createdAt));
  const n = (id: string) => fullName(users.find((x) => x.id === id));
  return (
    <>
      <PageHeader title="Mi perfil" subtitle={`${u.firstName} ${u.lastName} · ${u.email} · roles: ${u.roles.join(", ")}`} />
      {u.mustChangePassword && <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Por seguridad, cambiá la contraseña temporal asignada.</div>}
      <div className="grid gap-6 xl:grid-cols-3">
        <Section title="Cambiar contraseña"><ChangePasswordForm /></Section>
        <Section title="Delegar mis aprobaciones (vacaciones / ausencias)" className="xl:col-span-2">
          <DelegationForm canChooseFrom={false} users={users.filter((x) => x.isActive && x.id !== u.id).map((x) => ({ id: x.id, name: fullName(x) }))}
            delegations={d.map((x) => ({ id: x.id, from: n(x.fromUserId), to: n(x.toUserId), startsAt: fmtDate(x.startsAt), endsAt: fmtDate(x.endsAt), reason: x.reason, isActive: x.isActive }))} />
        </Section>
      </div>
    </>
  );
}
