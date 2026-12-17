/**
 * Definición declarativa de circuitos. Se guarda como JSON versionado (workflow_versions.definition).
 * Ningún circuito está codificado en la lógica: el motor interpreta esta estructura.
 */
export const STAGE_TYPES = {
  INICIO: { label: "Inicio", auto: true },
  VALIDACION: { label: "Validación", auto: false },
  APROBACION: { label: "Aprobación", auto: false },
  SOLICITUD_INFO: { label: "Solicitud de información", auto: false },
  CONDICION: { label: "Condición", auto: true },
  TAREA_MANUAL: { label: "Tarea manual", auto: false },
  LOGISTICA: { label: "Tarea logística", auto: false },
  RECEPCION: { label: "Recepción de mercadería", auto: false },
  FACTURACION: { label: "Facturación", auto: false },
  REFACTURACION: { label: "Refacturación", auto: false },
  NOTIFICACION: { label: "Envío de notificación", auto: true },
  INTEGRACION: { label: "Integración externa", auto: true },
  CALIDAD: { label: "Control de calidad", auto: true },
  CIERRE: { label: "Cierre", auto: true },
} as const;
export type StageType = keyof typeof STAGE_TYPES;

/** Acciones que un usuario puede ejecutar sobre una etapa. */
export const ACTIONS = {
  APROBAR: "Aprobar",
  RECHAZAR: "Rechazar",
  VALIDAR: "Validar",
  COMPLETAR: "Completar",
  SOLICITAR_INFO: "Solicitar información",
  CONFIRMAR_RECEPCION: "Confirmar recepción",
  EMITIR_NC: "Registrar NC emitida",
  AUTO: "Automática",
} as const;
export type ActionKey = keyof typeof ACTIONS;

/** Resultado con que se completa una etapa; las transiciones se disparan por resultado. */
export type Outcome =
  | "APROBADA" | "RECHAZADA" | "VALIDADA" | "COMPLETADA"
  | "RECEPCION_TOTAL" | "RECEPCION_PARCIAL" | "NC_EMITIDA" | "AUTO";

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { field: string; op: "eq" | "neq" | "in" | "nin" | "gt" | "gte" | "lt" | "lte" | "truthy" | "falsy"; value?: unknown };

export type StageDef = {
  key: string;
  name: string;
  type: StageType;
  /** Responsable configurable (tabla responsibles). */
  responsibleKey?: string;
  /** Asignación dinámica alternativa. */
  assignTo?: "SOLICITANTE" | "VENDEDOR" | "ANALISTA";
  /** Estado operativo que adopta el ticket mientras está en esta etapa. */
  operationalStatus?: string;
  slaHours?: number;
  allowInfoRequest?: boolean;
  /** Si se modifican datos relevantes luego de aprobar, esta aprobación se invalida y se repite. */
  reapproveOnChange?: boolean;
  /** Para NOTIFICACION: evento y destinatarios. */
  notify?: { event: string; to: ("SOLICITANTE" | "VENDEDOR" | "ANALISTA" | "OBSERVADORES")[] };
  observersToAdd?: ("VENDEDOR" | "ANALISTA" | "CTA_CTE")[];
  position?: { x: number; y: number };
  help?: string;
};

export type TransitionDef = {
  from: string;
  /** Resultado que dispara la transición (AUTO para nodos automáticos). */
  on: Outcome;
  to: string;
  when?: Condition;
  label?: string;
};

export type WorkflowDef = {
  start: string;
  stages: StageDef[];
  transitions: TransitionDef[];
  /** Condición para emitir NC (verificada además por el motor antes de registrar la emisión). */
  billingRequires?: { approvals?: boolean; reception?: boolean };
};

/** Contexto disponible para evaluar condiciones. */
export type WorkflowContext = Record<string, unknown> & {
  withdrawal: boolean;
  requiresLogistics: boolean;
  scope: "TOTAL" | "PARCIAL";
  priority: string;
  estimatedAmount: number;
  reasonCode: string;
  companyCode: string;
  receptionPartial?: boolean;
  hasStockMovement?: boolean;
};
