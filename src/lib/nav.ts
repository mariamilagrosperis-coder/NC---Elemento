export type NavItem = { href: string; label: string; icon: string; perms?: string[]; group: string };
/** Menú principal: cada usuario ve solo los módulos para los que tiene permisos. */
export const NAV: NavItem[] = [
  { href: "/", label: "Inicio", icon: "Home", group: "General" },
  { href: "/solicitudes/nueva", label: "Nueva solicitud", icon: "FilePlus2", perms: ["ticket.create"], group: "General" },
  { href: "/solicitudes?scope=mine", label: "Mis solicitudes", icon: "FileText", perms: ["ticket.view.own"], group: "General" },
  { href: "/pendientes", label: "Mis acciones pendientes", icon: "ListTodo", group: "General" },
  { href: "/solicitudes", label: "Todas las solicitudes", icon: "Files", perms: ["ticket.view.all", "ticket.view.department", "ticket.view.customers"], group: "General" },
  { href: "/aprobaciones", label: "Aprobaciones", icon: "BadgeCheck", perms: ["approval.act"], group: "Operación" },
  { href: "/logistica", label: "Logística y devoluciones", icon: "Truck", perms: ["logistics.manage"], group: "Operación" },
  { href: "/recepcion", label: "Recepción de mercadería", icon: "PackageCheck", perms: ["reception.manage"], group: "Operación" },
  { href: "/facturacion", label: "Facturación", icon: "Receipt", perms: ["billing.manage", "accounts.view"], group: "Operación" },
  { href: "/calidad", label: "Control de Calidad", icon: "ShieldCheck", perms: ["quality.manage", "quality.view"], group: "Operación" },
  { href: "/clientes", label: "Clientes", icon: "Building2", perms: ["customers.view"], group: "Consultas" },
  { href: "/comprobantes", label: "Comprobantes", icon: "ScrollText", perms: ["documents.view"], group: "Consultas" },
  { href: "/vencimientos", label: "Calendario de vencimientos", icon: "CalendarClock", perms: ["ticket.view.all", "ticket.view.department", "approval.act"], group: "Consultas" },
  { href: "/reportes", label: "Reportes", icon: "FileSpreadsheet", perms: ["reports.view"], group: "Gestión" },
  { href: "/dashboard", label: "Dashboard gerencial", icon: "BarChart3", perms: ["dashboard.view"], group: "Gestión" },
  { href: "/notificaciones", label: "Notificaciones", icon: "Bell", group: "Gestión" },
  { href: "/admin", label: "Administración", icon: "Settings", perms: ["admin.users", "admin.roles", "admin.config", "admin.import", "customers.manage", "documents.manage"], group: "Sistema" },
  { href: "/admin/circuitos", label: "Configuración de circuitos", icon: "Workflow", perms: ["workflow.design", "workflow.publish"], group: "Sistema" },
  { href: "/integracion-sap", label: "Integración SAP", icon: "Plug", perms: ["integration.manage"], group: "Sistema" },
  { href: "/auditoria", label: "Auditoría", icon: "History", perms: ["audit.view"], group: "Sistema" },
];
export function visibleNav(perms: string[]) {
  return NAV.filter((n) => !n.perms || n.perms.some((p) => perms.includes(p)));
}
