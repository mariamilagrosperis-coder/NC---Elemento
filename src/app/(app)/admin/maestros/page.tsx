import { requireUser } from "@/server/auth/session";
import { db } from "@/server/db";
import * as s from "@/server/db/schema";
import { PageHeader, Section } from "@/components/ui/basic";
import { ConfigTable } from "@/components/admin-forms";

export default async function Page() {
  await requireUser("admin.config");
  return (
    <>
      <PageHeader title="Sociedades, sectores y almacenes" />
      <div className="space-y-6">
        <Section title="Sociedades"><ConfigTable kind="companies" rows={await db.select().from(s.companies)} fields={[{ key: "name", label: "Razón social" }, { key: "cuit", label: "CUIT" }, { key: "sapCompanyDb", label: "Base SAP (CompanyDB)" }, { key: "isActive", label: "Activa", type: "bool" }]} /></Section>
        <Section title="Sectores"><ConfigTable kind="departments" rows={await db.select().from(s.departments)} fields={[{ key: "name", label: "Nombre" }, { key: "isActive", label: "Activo", type: "bool" }]} /></Section>
        <Section title="Almacenes"><ConfigTable kind="warehouses" rows={await db.select().from(s.warehouses)} fields={[{ key: "name", label: "Nombre" }, { key: "isActive", label: "Activo", type: "bool" }]} /></Section>
      </div>
    </>
  );
}
