import { requireUser, can } from "@/server/auth/session";
import { PageHeader } from "@/components/ui/basic";
import { ImportWizard } from "@/components/admin-forms";
import { IMPORTERS } from "@/server/services/imports";

export default async function Page({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const u = await requireUser("customers.manage", "documents.manage", "admin.import");
  const { tipo } = await searchParams;
  const perm = (k: string) => (k === "invgate" ? "admin.import" : ["comprobantes", "articulos", "almacenes"].includes(k) ? "documents.manage" : "customers.manage");
  const kinds = Object.entries(IMPORTERS).filter(([k]) => can(u, perm(k))).map(([key, v]) => ({ key, label: v.label, columns: v.columns }));
  return <><PageHeader title="Importaciones y migración" subtitle="Toda importación incluye vista previa, validación de errores y control de duplicados antes de confirmar. Fechas en formato DD/MM/AAAA o AAAA-MM-DD." />
    <ImportWizard kinds={kinds} initial={kinds.some((k) => k.key === tipo) ? tipo : undefined} /></>;
}
