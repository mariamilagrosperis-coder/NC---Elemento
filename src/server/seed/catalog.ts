/**
 * Configuración INICIAL de referencia (motivos, responsables y circuitos), tomada de la matriz
 * «Circuito Notas de Crédito (TO BE)». Todo esto se carga en la base y luego se administra desde
 * la aplicación; nada de esto queda fijo en la lógica del sistema.
 */
import type { StageDef, TransitionDef, WorkflowDef } from "../workflow/types";

export const RESPONSIBLES = [
  { key: "GER_COMERCIAL", label: "Gerencia Comercial", referenceNote: "Referencia documento TO BE: HV", role: "GERENCIA_COMERCIAL" },
  { key: "GER_ADMINISTRACION", label: "Gerencia de Administración", referenceNote: "Referencia documento TO BE: GL", role: "GERENCIA_ADMINISTRACION" },
  { key: "GER_PRODUCCION", label: "Gerencia de Producción", referenceNote: "Referencia documento TO BE: FS", role: "GERENCIA_PRODUCCION" },
  { key: "LOGISTICA_VALIDACION", label: "Logística — validación y coordinación", referenceNote: "Referencia documento TO BE: «Ari». Rol exacto a confirmar.", role: "LOGISTICA" },
  { key: "APROBACION_INTERMEDIA", label: "Aprobación / validación intermedia", referenceNote: "Referencia documento TO BE: «Fran». Su relación con Gerencia de Producción (FS) debe confirmarse.", role: "GERENCIA_PRODUCCION" },
  { key: "DEPOSITO_RECEPCION", label: "Depósito / Fábrica — recepción", referenceNote: null, role: "DEPOSITO" },
  { key: "FACTURACION", label: "Facturación", referenceNote: null, role: "FACTURACION" },
  { key: "REVISION_COMERCIAL", label: "Analista Comercial — revisión", referenceNote: "Revisión de recepciones parciales y diferencias", role: "ANALISTA_COMERCIAL" },
  { key: "APROBADOR_MARKETING", label: "Aprobador de Marketing (PENDIENTE DE DEFINIR)", referenceNote: "El documento indica «Gerencia Administración (HV)»: inconsistente. No habilitar en producción hasta confirmar.", role: null },
] as const;

/* ── Bloques reutilizables para construir los circuitos iniciales ── */
const S = {
  inicio: (): StageDef => ({ key: "INICIO", name: "Ticket creado", type: "INICIO" }),
  aprob: (resp: string, name: string): StageDef => ({ key: "APROBACION", name, type: "APROBACION", responsibleKey: resp, operationalStatus: "PENDIENTE_APROBACION", reapproveOnChange: true, slaHours: 16 }),
  logistica: (key = "LOGISTICA", name = "Coordinación logística y retiro"): StageDef => ({ key, name, type: "LOGISTICA", responsibleKey: "LOGISTICA_VALIDACION", operationalStatus: "PENDIENTE_COORDINACION_LOGISTICA", slaHours: 24 }),
  recepcion: (name = "Ingreso de mercadería a fábrica"): StageDef => ({ key: "RECEPCION", name, type: "RECEPCION", responsibleKey: "DEPOSITO_RECEPCION", operationalStatus: "PENDIENTE_INGRESO_FABRICA", slaHours: 40 }),
  revisionParcial: (): StageDef => ({ key: "REVISION_PARCIAL", name: "Revisión de recepción parcial", type: "TAREA_MANUAL", responsibleKey: "REVISION_COMERCIAL", operationalStatus: "EN_REVISION", slaHours: 16, help: "La recepción fue parcial: confirmar el importe a acreditar antes de facturar." }),
  facturacion: (): StageDef => ({ key: "FACTURACION", name: "Emisión de nota de crédito", type: "FACTURACION", responsibleKey: "FACTURACION", operationalStatus: "PENDIENTE_FACTURACION", slaHours: 16 }),
  cierre: (): StageDef => ({ key: "CIERRE", name: "Cierre", type: "CIERRE", operationalStatus: "COMPLETADA" }),
};
const T = (from: string, on: TransitionDef["on"], to: string, when?: TransitionDef["when"], label?: string): TransitionDef => ({ from, on, to, when, label });

function simpleApproval(resp: string, name: string): WorkflowDef {
  return {
    start: "INICIO",
    stages: [S.inicio(), S.aprob(resp, name), S.facturacion(), S.cierre()],
    transitions: [T("INICIO", "AUTO", "APROBACION"), T("APROBACION", "APROBADA", "FACTURACION"), T("FACTURACION", "NC_EMITIDA", "CIERRE")],
    billingRequires: { approvals: true, reception: false },
  };
}

/** Bloque recepción → (revisión si parcial) → facturación → cierre */
function receptionTail(stages: StageDef[], transitions: TransitionDef[], after?: StageDef[]) {
  stages.push(S.recepcion(), S.revisionParcial(), S.facturacion(), ...(after ?? []), S.cierre());
  transitions.push(
    T("RECEPCION", "RECEPCION_TOTAL", "FACTURACION"),
    T("RECEPCION", "RECEPCION_PARCIAL", "REVISION_PARCIAL", undefined, "Recepción parcial"),
    T("REVISION_PARCIAL", "COMPLETADA", "FACTURACION"),
  );
}

export const WORKFLOWS: Record<string, { name: string; def: WorkflowDef; publish: boolean }> = {
  WF_RECHAZO_CLIENTE: (() => {
    const stages: StageDef[] = [S.inicio()];
    const transitions: TransitionDef[] = [T("INICIO", "AUTO", "RECEPCION")];
    receptionTail(stages, transitions);
    stages.find((s) => s.key === "RECEPCION")!.name = "Control de ingreso a fábrica";
    transitions.push(T("FACTURACION", "NC_EMITIDA", "CIERRE"));
    return { name: "Rechazo cliente", publish: true, def: { start: "INICIO", stages, transitions, billingRequires: { approvals: false, reception: true } } };
  })(),
  WF_DEVOLUCION: (() => {
    const stages: StageDef[] = [S.inicio(), S.aprob("GER_COMERCIAL", "Aprobación Gerencia Comercial"), S.logistica()];
    const transitions: TransitionDef[] = [T("INICIO", "AUTO", "APROBACION"), T("APROBACION", "APROBADA", "LOGISTICA"), T("LOGISTICA", "COMPLETADA", "RECEPCION")];
    receptionTail(stages, transitions);
    transitions.push(T("FACTURACION", "NC_EMITIDA", "CIERRE"));
    return { name: "Devolución", publish: true, def: { start: "INICIO", stages, transitions, billingRequires: { approvals: true, reception: true } } };
  })(),
  WF_MEDIA_FALLADA: (() => {
    const stages: StageDef[] = [
      S.inicio(), S.aprob("GER_COMERCIAL", "Aprobación Gerencia Comercial"),
      S.logistica("LOGISTICA_RETIRO", "Logística: coordinación de retiro"),
      { key: "VALIDACION_FALLA", name: "Validación intermedia de la falla", type: "VALIDACION", responsibleKey: "APROBACION_INTERMEDIA", operationalStatus: "EN_REVISION", slaHours: 16 },
      S.logistica("LOGISTICA_TRASLADO", "Logística: traslado a fábrica"),
    ];
    stages[4].operationalStatus = "MERCADERIA_EN_TRANSITO";
    const transitions: TransitionDef[] = [
      T("INICIO", "AUTO", "APROBACION"), T("APROBACION", "APROBADA", "LOGISTICA_RETIRO"),
      T("LOGISTICA_RETIRO", "COMPLETADA", "VALIDACION_FALLA"), T("VALIDACION_FALLA", "VALIDADA", "LOGISTICA_TRASLADO"),
      T("LOGISTICA_TRASLADO", "COMPLETADA", "RECEPCION"),
    ];
    receptionTail(stages, transitions, [{ key: "CALIDAD", name: "Apertura de caso de Control de Calidad", type: "CALIDAD" }]);
    transitions.push(T("FACTURACION", "NC_EMITIDA", "CALIDAD"), T("CALIDAD", "AUTO", "CIERRE"));
    return { name: "Media fallada", publish: true, def: { start: "INICIO", stages, transitions, billingRequires: { approvals: true, reception: true } } };
  })(),
  ...Object.fromEntries((["WF_FALTANTE", "WF_FALTANTE_STOCK"] as const).map((code) => {
    const stages: StageDef[] = [
      S.inicio(),
      { key: "VALIDACION", name: "Validación del faltante", type: "VALIDACION", responsibleKey: "LOGISTICA_VALIDACION", operationalStatus: "PENDIENTE_VALIDACION", slaHours: 16 },
      { ...S.aprob("APROBACION_INTERMEDIA", "Aprobación del faltante (Producción)") },
      { key: "REQUIERE_MOVIMIENTO", name: "¿Implica movimiento físico?", type: "CONDICION" },
    ];
    const transitions: TransitionDef[] = [
      T("INICIO", "AUTO", "VALIDACION"), T("VALIDACION", "VALIDADA", "APROBACION"), T("APROBACION", "APROBADA", "REQUIERE_MOVIMIENTO"),
      T("REQUIERE_MOVIMIENTO", "AUTO", "RECEPCION", { field: "requiresLogistics", op: "truthy" }, "Con movimiento"),
      T("REQUIERE_MOVIMIENTO", "AUTO", "FACTURACION", undefined, "Sin movimiento"),
    ];
    receptionTail(stages, transitions);
    stages.find((s) => s.key === "RECEPCION")!.name = "Análisis de ingreso (almacén sujeto a análisis)";
    transitions.push(T("FACTURACION", "NC_EMITIDA", "CIERRE"));
    return [code, { name: code === "WF_FALTANTE" ? "Faltante" : "Faltante de stock", publish: true, def: { start: "INICIO", stages, transitions, billingRequires: { approvals: true, reception: false } } }];
  })),
  WF_ANULACION_ANTICIPO: { name: "Anulación factura anticipo", publish: true, def: simpleApproval("GER_ADMINISTRACION", "Aprobación Gerencia de Administración") },
  WF_ERROR_ADMINISTRACION: { name: "Error de Administración", publish: true, def: simpleApproval("GER_ADMINISTRACION", "Aprobación Gerencia de Administración") },
  WF_ERROR_PEDIDO: (() => {
    const stages: StageDef[] = [S.inicio(), S.aprob("GER_COMERCIAL", "Aprobación Gerencia Comercial"),
      { key: "REQUIERE_LOGISTICA", name: "¿Requiere intervención logística?", type: "CONDICION" }, S.logistica()];
    const transitions: TransitionDef[] = [
      T("INICIO", "AUTO", "APROBACION"), T("APROBACION", "APROBADA", "REQUIERE_LOGISTICA"),
      T("REQUIERE_LOGISTICA", "AUTO", "LOGISTICA", { any: [{ field: "requiresLogistics", op: "truthy" }, { field: "withdrawal", op: "truthy" }] }, "Con logística"),
      T("REQUIERE_LOGISTICA", "AUTO", "FACTURACION", undefined, "Sin logística"),
      T("LOGISTICA", "COMPLETADA", "RECEPCION"),
    ];
    receptionTail(stages, transitions);
    transitions.push(T("FACTURACION", "NC_EMITIDA", "CIERRE"));
    return { name: "Error gestión de pedido", publish: true, def: { start: "INICIO", stages, transitions, billingRequires: { approvals: true, reception: false } } };
  })(),
  WF_ACUERDOS_COMERCIALES: { name: "Acuerdos comerciales", publish: true, def: simpleApproval("GER_COMERCIAL", "Aprobación Gerencia Comercial") },
  WF_PROMOCIONES: { name: "Descuento por promociones", publish: true, def: simpleApproval("GER_COMERCIAL", "Aprobación Gerencia Comercial") },
  WF_PRONTO_PAGO: { name: "Pronto pago", publish: true, def: simpleApproval("GER_ADMINISTRACION", "Aprobación Gerencia de Administración") },
  WF_RECHAZO_FCE: (() => {
    const def = simpleApproval("GER_ADMINISTRACION", "Aprobación Gerencia de Administración");
    def.stages.splice(3, 0, { key: "REFACTURACION", name: "Seguimiento de refacturación", type: "REFACTURACION", responsibleKey: "FACTURACION", operationalStatus: "PENDIENTE_REFACTURACION", slaHours: 24 });
    def.transitions = def.transitions.filter((t) => t.from !== "FACTURACION");
    def.transitions.push(T("FACTURACION", "NC_EMITIDA", "REFACTURACION"), T("REFACTURACION", "COMPLETADA", "CIERRE"));
    return { name: "Rechazo de FCE", publish: true, def };
  })(),
  // Marketing: queda en BORRADOR hasta confirmar el aprobador.
  WF_MARKETING: { name: "Marketing (pendiente de confirmar)", publish: false, def: simpleApproval("APROBADOR_MARKETING", "Aprobación (responsable a confirmar)") },
};

type ReasonSeed = {
  code: string; name: string; description: string; usageHelp: string; workflow: string;
  withdrawalRule: "REQUERIDO" | "PERMITIDO" | "NO_PERMITIDO" | "EVALUAR";
  requiresDocument?: boolean; requiredFields?: string[]; itemFields?: string[];
  referenceWarehouse?: string; billingCondition: string; createsQualityCase?: boolean; isEnabled?: boolean; pendingNote?: string;
};
const QTY_FIELDS = ["qtyInvoiced", "qtyClaimed", "qtyToReturn", "batch", "warehouseCode", "notes"];
const PRICE_FIELDS = ["qtyInvoiced", "qtyClaimed", "unitPriceOriginal", "unitPriceCorrect", "priceList", "commercialPriority", "discountOriginal", "discountCorrect", "estimatedAmount", "notes"];

export const REASONS: ReasonSeed[] = [
  { code: "01", name: "NC DEVOLUCIÓN", description: "Mercadería aceptada por el cliente al momento de la entrega y posteriormente devuelta.", usageHelp: "Usar cuando el cliente RECIBIÓ la mercadería y luego la devuelve. Si la rechazó en la entrega, usar «Rechazo cliente».", workflow: "WF_DEVOLUCION", withdrawalRule: "PERMITIDO", itemFields: QTY_FIELDS, referenceWarehouse: "01", billingCondition: "Ingreso de mercadería" },
  { code: "02", name: "NC MEDIA FALLADA", description: "Mercadería defectuosa: agujeros, manchas, humedad u otras fallas de calidad.", usageHelp: "Usar ante defectos de calidad. Adjuntar fotografías de la falla. Al emitirse la NC se abrirá un caso de Control de Calidad.", workflow: "WF_MEDIA_FALLADA", withdrawalRule: "PERMITIDO", itemFields: QTY_FIELDS, referenceWarehouse: "03", billingCondition: "Ingreso de mercadería", createsQualityCase: true },
  { code: "03", name: "NC RECHAZO CLIENTE", description: "Mercadería que el cliente rechaza al momento de la entrega y no acepta recibir.", usageHelp: "Usar solo si el cliente NO aceptó la entrega. No requiere aprobación: se emite al confirmarse el ingreso a fábrica.", workflow: "WF_RECHAZO_CLIENTE", withdrawalRule: "PERMITIDO", itemFields: QTY_FIELDS, referenceWarehouse: "01", billingCondition: "Ingreso de mercadería a fábrica" },
  { code: "04", name: "NC FALTANTE STOCK", description: "Mercadería facturada que no pudo ser entregada por falta de stock.", usageHelp: "Usar cuando se facturó y no había stock para entregar. Si el problema fue de preparación o transporte, usar «Faltante».", workflow: "WF_FALTANTE_STOCK", withdrawalRule: "EVALUAR", itemFields: QTY_FIELDS, referenceWarehouse: "03 (sujeto a análisis)", billingCondition: "Validación del faltante" },
  { code: "05", name: "NC FALTANTE", description: "Diferencia entre la mercadería facturada y la efectivamente entregada (faltante total o parcial).", usageHelp: "Usar cuando el cliente recibió menos de lo facturado. Indicar artículos y cantidades faltantes.", workflow: "WF_FALTANTE", withdrawalRule: "EVALUAR", itemFields: QTY_FIELDS, referenceWarehouse: "03 (sujeto a análisis)", billingCondition: "Validación del faltante" },
  { code: "06", name: "NC ANULACIÓN FACTURA ANTICIPO", description: "Anulación de facturas emitidas en concepto de anticipo.", usageHelp: "Solo para facturas de anticipo. No implica movimiento de mercadería.", workflow: "WF_ANULACION_ANTICIPO", withdrawalRule: "NO_PERMITIDO", billingCondition: "Aprobación" },
  { code: "07", name: "NC ERROR DE ADMINISTRACIÓN", description: "Errores en la emisión de la factura, pura y exclusivamente administrativos.", usageHelp: "Errores administrativos de facturación. Si el error se originó en la carga del pedido, usar «Error gestión de pedido».", workflow: "WF_ERROR_ADMINISTRACION", withdrawalRule: "NO_PERMITIDO", billingCondition: "Aprobación" },
  { code: "08", name: "NC ERROR GESTIÓN DE PEDIDO", description: "Errores en la carga del pedido: prioridades, descuentos, listas de precios, cantidades, razón social, artículos u otros datos.", usageHelp: "Indicar el valor original y el correcto (precio, descuento, lista o prioridad) por artículo.", workflow: "WF_ERROR_PEDIDO", withdrawalRule: "EVALUAR", itemFields: PRICE_FIELDS, billingCondition: "Según el caso" },
  { code: "09", name: "NC ACUERDOS COMERCIALES", description: "Descuentos previamente pactados con clientes.", usageHelp: "Adjuntar o referenciar el acuerdo comercial vigente.", workflow: "WF_ACUERDOS_COMERCIALES", withdrawalRule: "NO_PERMITIDO", requiredFields: ["estimatedAmount"], itemFields: ["commercialAgreement", "estimatedAmount", "notes"], billingCondition: "Aprobación" },
  { code: "10", name: "NC DESCUENTO POR PROMOCIONES", description: "Ajustes por promociones específicas (ej. 2x1), que pueden no estar asociados a una factura puntual.", usageHelp: "Puede cargarse sin comprobante asociado. Describir la promoción y el período.", workflow: "WF_PROMOCIONES", withdrawalRule: "NO_PERMITIDO", requiresDocument: false, requiredFields: ["estimatedAmount"], billingCondition: "Aprobación" },
  { code: "11", name: "NC PRONTO PAGO", description: "Descuentos otorgados por pago anticipado según condiciones comerciales acordadas.", usageHelp: "Indicar el comprobante cancelado anticipadamente y el porcentaje aplicado.", workflow: "WF_PRONTO_PAGO", withdrawalRule: "NO_PERMITIDO", requiredFields: ["estimatedAmount"], billingCondition: "Aprobación" },
  { code: "12", name: "NC RECHAZO DE FCE", description: "NC generada por rechazo de Factura de Crédito Electrónica en ARCA, con posterior refacturación.", usageHelp: "Usar solo para FCE rechazadas en ARCA. Luego de la NC, Facturación registra la refacturación.", workflow: "WF_RECHAZO_FCE", withdrawalRule: "NO_PERMITIDO", billingCondition: "Aprobación" },
  { code: "13", name: "NC MARKETING", description: "Descuentos vinculados a acciones de marketing: promociones, puntos de venta, rifas, sorteos y similares.", usageHelp: "Motivo pendiente de configuración definitiva.", workflow: "WF_MARKETING", withdrawalRule: "NO_PERMITIDO", requiresDocument: false, billingCondition: "Aprobación", isEnabled: false, pendingNote: "Aprobador pendiente de confirmar: la documentación indica «Gerencia Administración (HV)», inconsistente con el resto de los circuitos." },
];

export const PERMISSIONS: [code: string, module: string, description: string][] = [
  ["ticket.create", "Solicitudes", "Crear solicitudes y borradores"],
  ["ticket.view.own", "Solicitudes", "Ver solicitudes propias y en las que participa"],
  ["ticket.view.customers", "Solicitudes", "Ver solicitudes de clientes asignados"],
  ["ticket.view.department", "Solicitudes", "Ver solicitudes de su sector"],
  ["ticket.view.all", "Solicitudes", "Ver todas las solicitudes"],
  ["ticket.comment", "Solicitudes", "Comentar y adjuntar"],
  ["ticket.cancel", "Solicitudes", "Cancelar solicitudes propias"],
  ["ticket.observers", "Solicitudes", "Agregar observadores"],
  ["approval.act", "Aprobaciones", "Bandeja de aprobaciones y validaciones"],
  ["logistics.manage", "Logística", "Gestionar retiros y devoluciones"],
  ["reception.manage", "Recepción", "Confirmar recepción de mercadería"],
  ["billing.manage", "Facturación", "Registrar emisión de NC y refacturación"],
  ["accounts.view", "Cuentas Corrientes", "Consultar NC emitidas y ajustes"],
  ["quality.manage", "Calidad", "Gestionar casos de Control de Calidad"],
  ["quality.view", "Calidad", "Consultar casos de Calidad"],
  ["customers.view", "Clientes", "Consultar clientes"],
  ["customers.manage", "Clientes", "Administrar e importar clientes"],
  ["documents.view", "Comprobantes", "Consultar comprobantes"],
  ["documents.manage", "Comprobantes", "Importar comprobantes, artículos y maestros"],
  ["dashboard.view", "Dashboard", "Dashboard gerencial"],
  ["reports.view", "Reportes", "Consultar reportes"],
  ["reports.export", "Reportes", "Exportar a Excel / CSV"],
  ["task.reassign", "Workflow", "Reasignar tareas"],
  ["workflow.design", "Workflow", "Diseñar y simular circuitos"],
  ["workflow.publish", "Workflow", "Publicar versiones de circuitos"],
  ["admin.users", "Administración", "Administrar usuarios"],
  ["admin.roles", "Administración", "Administrar roles y permisos"],
  ["admin.config", "Administración", "Motivos, responsables, SLA, calendario, plantillas"],
  ["admin.import", "Administración", "Migración desde InvGate"],
  ["integration.manage", "Integración SAP", "Configurar y probar la integración SAP"],
  ["audit.view", "Auditoría", "Consultar auditoría y registros de acceso"],
];

const P = (...c: string[]) => c;
const BASE = P("ticket.view.own", "ticket.comment");
export const ROLES: { code: string; name: string; perms: string[] }[] = [
  { code: "SOLICITANTE", name: "Solicitante", perms: [...BASE, "ticket.create", "ticket.cancel", "customers.view", "documents.view"] },
  { code: "COMERCIAL", name: "Comercial / Vendedor", perms: [...BASE, "ticket.create", "ticket.cancel", "ticket.view.customers", "customers.view", "documents.view"] },
  { code: "ANALISTA_COMERCIAL", name: "Analista Comercial", perms: [...BASE, "ticket.create", "ticket.cancel", "ticket.view.customers", "ticket.view.department", "approval.act", "customers.view", "documents.view", "ticket.observers"] },
  { code: "GERENCIA_COMERCIAL", name: "Gerencia Comercial", perms: [...BASE, "ticket.view.department", "ticket.view.customers", "approval.act", "dashboard.view", "reports.view", "reports.export", "customers.view", "documents.view", "ticket.observers"] },
  { code: "GERENCIA_ADMINISTRACION", name: "Gerencia de Administración", perms: [...BASE, "ticket.view.all", "approval.act", "dashboard.view", "reports.view", "reports.export", "customers.view", "documents.view"] },
  { code: "GERENCIA_PRODUCCION", name: "Gerencia de Producción", perms: [...BASE, "ticket.view.department", "approval.act", "dashboard.view", "reports.view", "quality.view", "documents.view"] },
  { code: "LOGISTICA", name: "Logística", perms: [...BASE, "ticket.create", "approval.act", "logistics.manage", "reception.manage", "customers.view", "documents.view"] },
  { code: "DEPOSITO", name: "Depósito / Fábrica", perms: [...BASE, "reception.manage", "documents.view"] },
  { code: "FACTURACION", name: "Facturación", perms: [...BASE, "ticket.create", "ticket.cancel", "ticket.view.all", "billing.manage", "customers.view", "documents.view", "documents.manage"] },
  { code: "CUENTAS_CORRIENTES", name: "Cuentas Corrientes", perms: [...BASE, "ticket.view.all", "accounts.view", "customers.view", "documents.view", "reports.view"] },
  { code: "CALIDAD", name: "Calidad", perms: [...BASE, "quality.manage", "quality.view", "documents.view"] },
  { code: "PMO", name: "PMO / Supervisor de procesos", perms: [...BASE, "ticket.view.all", "dashboard.view", "reports.view", "reports.export", "audit.view", "workflow.design", "task.reassign", "quality.view", "customers.view", "documents.view", "ticket.observers"] },
  { code: "ADMIN", name: "Administrador del sistema", perms: PERMISSIONS.map((p) => p[0]) },
];

export const NOTIFICATION_TEMPLATES: [event: string, subject: string, body: string][] = [
  ["TICKET_CREADO", "Solicitud creada", "Se creó la solicitud {{number}} ({{reason}}) para {{customer}}."],
  ["TAREA_ASIGNADA", "Tarea asignada: {{stage}}", "Tenés una tarea pendiente en la solicitud {{number}}: {{stage}}."],
  ["APROBACION_SOLICITADA", "Pendiente de aprobación", "La solicitud {{number}} ({{customer}}) requiere tu aprobación."],
  ["APROBADA", "Aprobada", "La solicitud {{number}} fue aprobada en la etapa {{stage}}."],
  ["RECHAZADA", "Rechazada", "La solicitud {{number}} fue rechazada. Motivo: {{comment}}"],
  ["INFO_SOLICITADA", "Se solicita información", "Se solicita información adicional para {{number}}: {{comment}}"],
  ["INFO_RESPONDIDA", "Información respondida", "El solicitante respondió la solicitud de información de {{number}}."],
  ["CAMBIO_ESTADO", "Cambio de estado: {{stage}}", "La solicitud {{number}} avanzó a la etapa {{stage}}."],
  ["OBSERVADOR", "Fuiste agregado como observador", "Fuiste agregado como observador de la solicitud {{number}}."],
  ["MENCION", "Te mencionaron", "{{actor}} te mencionó en la solicitud {{number}}: {{comment}}"],
  ["RETIRO_PROGRAMADO", "Retiro programado", "Se programó el retiro de mercadería de {{number}}."],
  ["MERCADERIA_RECIBIDA", "Mercadería recibida", "Se confirmó la recepción de mercadería de {{number}}."],
  ["PROXIMA_VENCER", "Próxima a vencer", "La etapa {{stage}} de {{number}} está próxima a vencer."],
  ["VENCIDA", "Vencida", "La etapa {{stage}} de {{number}} está fuera de término."],
  ["NC_EMITIDA", "NC emitida", "Se registró la emisión de la nota de crédito {{comment}} para {{number}}."],
  ["CANCELADA", "Cancelada", "La solicitud {{number}} fue cancelada."],
  ["CERRADA", "Cerrada", "La solicitud {{number}} fue completada."],
];

/** Feriados nacionales de referencia (Argentina 2026). Verificar y completar desde Administración. */
export const HOLIDAYS_2026: [string, string][] = [
  ["2026-01-01", "Año Nuevo"], ["2026-02-16", "Carnaval"], ["2026-02-17", "Carnaval"],
  ["2026-03-24", "Día Nacional de la Memoria por la Verdad y la Justicia"], ["2026-04-02", "Día del Veterano y de los Caídos en Malvinas"],
  ["2026-04-03", "Viernes Santo"], ["2026-05-01", "Día del Trabajador"], ["2026-05-25", "Día de la Revolución de Mayo"],
  ["2026-06-15", "Paso a la Inmortalidad del Gral. Güemes (trasladable)"], ["2026-06-20", "Paso a la Inmortalidad del Gral. Belgrano"],
  ["2026-07-09", "Día de la Independencia"], ["2026-08-17", "Paso a la Inmortalidad del Gral. San Martín (trasladable)"],
  ["2026-10-12", "Día del Respeto a la Diversidad Cultural (trasladable)"], ["2026-11-23", "Día de la Soberanía Nacional (trasladable)"],
  ["2026-12-08", "Inmaculada Concepción de María"], ["2026-12-25", "Navidad"],
];
