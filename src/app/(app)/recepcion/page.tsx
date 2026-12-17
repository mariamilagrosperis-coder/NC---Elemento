import { requireUser } from "@/server/auth/session";
import { PageHeader } from "@/components/ui/basic";
import { Inbox } from "@/components/inbox";
export default async function Page() {
  const u = await requireUser("reception.manage");
  return <><PageHeader title="Recepción de mercadería" subtitle="Confirmá cantidades efectivamente recibidas, almacén de ingreso y diferencias. Las recepciones parciales generan una revisión." />
    <Inbox user={u} stageTypes={["RECEPCION"]} title="Pendientes de ingreso a fábrica" othersTitle="Otras recepciones pendientes" /></>;
}
