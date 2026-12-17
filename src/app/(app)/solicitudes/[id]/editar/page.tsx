import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { formOptions } from "@/server/services/form-data";
import { PageHeader } from "@/components/ui/basic";
import { TicketForm } from "@/components/ticket-form";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("ticket.create");
  const { id } = await params;
  const [t] = await db.select().from(s.tickets).where(eq(s.tickets.id, id));
  if (!t || t.requesterId !== u.id) notFound();
  if (t.status !== "BORRADOR") redirect(`/solicitudes/${id}`);
  const [c] = await db.select().from(s.customers).where(eq(s.customers.id, t.customerId));
  const items = await db.select().from(s.ticketItems).where(eq(s.ticketItems.ticketId, id));
  const o = await formOptions();
  const str = (v: unknown) => (v == null ? "" : String(v));
  return (
    <>
      <PageHeader title={`Editar borrador ${t.number}`} />
      <TicketForm reasons={o.reasons} companies={o.companies} initial={{
        ticketId: t.id, origin: t.origin, customer: { id: c.id, code: c.code, name: c.businessName }, companyId: t.companyId, reasonId: t.reasonId, docType: t.docType ?? "FC",
        docRef: t.docNumber ? `${t.docPointOfSale}-${t.docNumber}` : "", docDate: t.docDate ?? "", description: t.description, withdrawal: t.withdrawal, scope: t.scope, priority: t.priority,
        estimatedAmount: str(t.estimatedAmount), currency: t.currency, requiresLogistics: t.requiresLogistics,
        items: items.map((i) => Object.fromEntries(Object.entries({ productCode: i.productCode, description: i.description, uom: i.uom, qtyInvoiced: i.qtyInvoiced, qtyClaimed: i.qtyClaimed, qtyToReturn: i.qtyToReturn,
          unitPriceOriginal: i.unitPriceOriginal, unitPriceCorrect: i.unitPriceCorrect, priceList: i.priceList, commercialPriority: i.commercialPriority, discountOriginal: i.discountOriginal, discountCorrect: i.discountCorrect,
          estimatedAmount: i.estimatedAmount, commercialAgreement: i.commercialAgreement, batch: i.batch, warehouseCode: i.warehouseCode, notes: i.notes }).map(([k, v]) => [k, str(v)]))),
      }} />
    </>
  );
}
