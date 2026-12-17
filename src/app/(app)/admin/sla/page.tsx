import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader } from "@/components/ui/basic";
import { ConfigTable } from "@/components/admin-forms";
import { STAGE_TYPES } from "@/server/workflow/types";
import { PRIORITIES } from "@/lib/constants";

export default async function Page() {
  await requireUser("admin.config");
  const rows = await db.select().from(s.slaConfigurations);
  const reasons = await db.select().from(s.creditNoteReasons);
  const depts = await db.select().from(s.departments);
  return (
    <>
      <PageHeader title="Niveles de servicio (SLA)" subtitle="Valores de REFERENCIA pendientes de validación del negocio. Se aplica la regla más específica (motivo > etapa > tipo > prioridad/área). «TOTAL» = tiempo total de resolución." />
      <ConfigTable kind="sla" allowCreate rows={rows} fields={[
        { key: "name", label: "Nombre" }, { key: "businessHours", label: "Horas hábiles", type: "number" }, { key: "warnPercent", label: "% aviso amarillo", type: "number" },
        { key: "stageType", label: "Tipo de etapa", type: "select", options: [{ value: "TOTAL", label: "TOTAL (resolución)" }, ...Object.entries(STAGE_TYPES).filter(([, v]) => !v.auto).map(([k, v]) => ({ value: k, label: v.label }))] },
        { key: "stageKey", label: "Clave de etapa (opcional)" }, { key: "reasonId", label: "Motivo", type: "select", options: reasons.map((r) => ({ value: r.id, label: `${r.code} ${r.name}` })) },
        { key: "priority", label: "Prioridad", type: "select", options: Object.entries(PRIORITIES).map(([k, v]) => ({ value: k, label: v })) },
        { key: "departmentId", label: "Área", type: "select", options: depts.map((d) => ({ value: d.id, label: d.name })) },
        { key: "escalate", label: "Escalar al superior", type: "bool" }, { key: "isActive", label: "Activo", type: "bool" },
      ]} />
    </>
  );
}
