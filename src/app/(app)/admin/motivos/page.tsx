import { asc } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { ConfigTable } from "@/components/admin-forms";

export default async function Page() {
  await requireUser("admin.config");
  const rows = await db.select().from(s.creditNoteReasons).orderBy(asc(s.creditNoteReasons.sortOrder));
  const wfs = await db.select().from(s.workflows);
  return (
    <>
      <PageHeader title="Motivos de nota de crédito" subtitle="Campos de ítems disponibles: qtyInvoiced, qtyClaimed, qtyToReturn, unitPriceOriginal, unitPriceCorrect, priceList, commercialPriority, discountOriginal, discountCorrect, estimatedAmount, commercialAgreement, batch, warehouseCode, notes. Campos obligatorios: estimatedAmount, docDate, items." />
      <ConfigTable kind="reasons" rows={rows} fields={[
        { key: "name", label: "Nombre" }, { key: "isEnabled", label: "Habilitado", type: "bool" },
        { key: "workflowId", label: "Circuito", type: "select", options: wfs.map((w) => ({ value: w.id, label: w.name })) },
        { key: "withdrawalRule", label: "Retiro", type: "select", options: [{ value: "PERMITIDO", label: "Permitido" }, { value: "REQUERIDO", label: "Requerido" }, { value: "NO_PERMITIDO", label: "No permitido" }, { value: "EVALUAR", label: "Evaluar caso a caso" }] },
        { key: "requiresDocument", label: "Requiere comprobante", type: "bool" }, { key: "requiresItemsWhenPartial", label: "Ítems obligatorios si es parcial", type: "bool" },
        { key: "requiredFields", label: "Campos obligatorios", type: "json" }, { key: "itemFields", label: "Campos de ítems", type: "json" },
        { key: "autoObserverKinds", label: "Observadores automáticos", type: "json" }, { key: "referenceWarehouse", label: "Almacén de referencia" },
        { key: "billingCondition", label: "Condición para facturar" }, { key: "description", label: "Descripción", type: "textarea" }, { key: "usageHelp", label: "Cuándo utilizarlo (ayuda al usuario)", type: "textarea" },
        { key: "pendingNote", label: "Nota de pendiente", type: "textarea" },
      ]} />
    </>
  );
}
