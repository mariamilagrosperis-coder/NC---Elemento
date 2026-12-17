import { asc, eq } from "drizzle-orm";
import { db } from "../db";
import { creditNoteReasons, companies } from "../db/schema";
import type { ReasonOpt } from "@/components/ticket-form";

export async function formOptions() {
  const reasons = await db.select().from(creditNoteReasons).orderBy(asc(creditNoteReasons.sortOrder));
  const comps = await db.select().from(companies).where(eq(companies.isActive, true));
  return {
    reasons: reasons.map((r) => ({ id: r.id, code: r.code, name: r.name, description: r.description, usageHelp: r.usageHelp, withdrawalRule: r.withdrawalRule, requiresDocument: r.requiresDocument,
      itemFields: r.itemFields as string[], requiredFields: r.requiredFields as string[], isEnabled: r.isEnabled, pendingNote: r.pendingNote, referenceWarehouse: r.referenceWarehouse, billingCondition: r.billingCondition })) as ReasonOpt[],
    companies: comps.map((c) => ({ id: c.id, code: c.code, name: c.name })),
  };
}
