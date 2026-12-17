import { requireUser } from "@/server/auth/session";
import { PageHeader } from "@/components/ui/basic";
import { Inbox } from "@/components/inbox";
export default async function Page() {
  const u = await requireUser("approval.act");
  return <><PageHeader title="Aprobaciones" subtitle="Solicitudes que requieren tu aprobación o validación. No es posible omitir aprobaciones obligatorias." />
    <Inbox user={u} stageTypes={["APROBACION", "VALIDACION", "TAREA_MANUAL"]} title="Pendientes de mi aprobación / validación" othersTitle="Otras aprobaciones en curso visibles para mí" /></>;
}
