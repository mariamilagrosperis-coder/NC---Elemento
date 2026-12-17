import { asc } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { getSetting } from "@/server/services/sla";
import { PageHeader } from "@/components/ui/basic";
import { HolidaysEditor } from "@/components/admin-forms";

export default async function Page() {
  await requireUser("admin.config");
  const h = await db.select().from(s.holidays).orderBy(asc(s.holidays.date));
  const hours = await getSetting(db, "calendar.workHours", { startHour: 9, endHour: 18 });
  return <><PageHeader title="Calendario laboral" subtitle="Feriados de referencia cargados para 2026: verificar contra el calendario oficial y completar los feriados puente o no laborables que decida la empresa." /><HolidaysEditor holidays={h} hours={hours} /></>;
}
