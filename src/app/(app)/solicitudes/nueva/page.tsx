import { requireUser } from "@/server/auth/session";
import { formOptions } from "@/server/services/form-data";
import { PageHeader } from "@/components/ui/basic";
import { TicketForm } from "@/components/ticket-form";

export default async function Page() {
  await requireUser("ticket.create");
  const o = await formOptions();
  return (
    <>
      <PageHeader title="Nueva solicitud de nota de crédito" subtitle="El número de ticket se asigna automáticamente. El circuito de aprobación se determina según el motivo." />
      <TicketForm reasons={o.reasons} companies={o.companies} />
    </>
  );
}
