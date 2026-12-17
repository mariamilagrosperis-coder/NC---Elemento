import Link from "next/link";
import { requireUser, can } from "@/server/auth/session";
import { PageHeader } from "@/components/ui/basic";

const CARDS = [
  ["/admin/usuarios", "Usuarios", "Altas, bajas, bloqueos, roles múltiples y contraseñas temporales.", "admin.users"],
  ["/admin/roles", "Roles y permisos", "Matriz de permisos por rol (validados en frontend y backend).", "admin.roles"],
  ["/admin/motivos", "Motivos de NC", "Descripción, ayuda, campos obligatorios, compatibilidad de retiro, circuito asociado.", "admin.config"],
  ["/admin/responsables", "Responsables y aprobadores", "Quién aprueba cada etapa (usuario o rol). Sin personas fijas en el código.", "admin.config"],
  ["/admin/circuitos", "Circuitos (workflows)", "Editor visual, versiones, simulación y publicación.", "workflow.design"],
  ["/admin/sla", "SLA", "Plazos por motivo, etapa, área y prioridad (horas hábiles).", "admin.config"],
  ["/admin/calendario", "Calendario laboral", "Jornada y feriados.", "admin.config"],
  ["/admin/plantillas", "Plantillas de notificación", "Asunto y texto por evento; canal interno y correo.", "admin.config"],
  ["/admin/delegaciones", "Delegaciones", "Delegación de aprobaciones por vacaciones o ausencias.", "admin.users"],
  ["/admin/maestros", "Sociedades, sectores y almacenes", "STS / RIAG, sectores y almacenes de referencia.", "admin.config"],
  ["/admin/importaciones", "Importaciones y migración", "Clientes, artículos, vendedores, almacenes, comprobantes e histórico InvGate.", "customers.manage|documents.manage|admin.import"],
];
export default async function Page() {
  const u = await requireUser("admin.users", "admin.roles", "admin.config", "admin.import", "customers.manage", "documents.manage");
  return (
    <>
      <PageHeader title="Administración" subtitle="Parametrización del sistema sin necesidad de desarrollo. Cada cambio queda auditado." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {CARDS.filter(([, , , p]) => p.split("|").some((x) => can(u, x))).map(([href, t, d]) => (
          <Link key={href} href={href} className="card p-5 transition hover:border-brand-200 hover:shadow"><div className="font-semibold text-gray-900">{t}</div><p className="mt-1 text-sm text-gray-600">{d}</p></Link>))}
      </div>
    </>
  );
}
