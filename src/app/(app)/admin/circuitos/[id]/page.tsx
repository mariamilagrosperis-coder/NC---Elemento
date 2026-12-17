import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { requireUser, can } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { WorkflowEditor } from "@/components/workflow-editor";
import { OPERATIONAL_STATUS } from "@/lib/constants";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("workflow.design", "workflow.publish");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [w] = await db.select().from(s.workflows).where(eq(s.workflows.id, id));
  if (!w) notFound();
  const versions = await db.select().from(s.workflowVersions).where(eq(s.workflowVersions.workflowId, id)).orderBy(desc(s.workflowVersions.version));
  const resp = await db.select().from(s.responsibles);
  return (
    <>
      <PageHeader title={`Circuito: ${w.name}`} subtitle={w.code} />
      <WorkflowEditor workflowId={id} canPublish={can(u, "workflow.publish")} canDesign={can(u, "workflow.design")}
        versions={versions.map((v) => ({ id: v.id, version: v.version, status: v.status, definition: v.definition as any, notes: v.notes }))}
        responsibles={resp.map((r) => ({ key: r.key, label: r.label }))} operationalStatuses={OPERATIONAL_STATUS} />
    </>
  );
}
