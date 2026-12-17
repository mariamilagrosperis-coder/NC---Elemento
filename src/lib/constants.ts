export const TICKET_STATUS: Record<string, { label: string; color: string }> = {
  BORRADOR: { label: "Borrador", color: "bg-gray-100 text-gray-700" },
  EN_PROCESO: { label: "En proceso", color: "bg-blue-50 text-blue-700" },
  PENDIENTE_INFORMACION: { label: "Pendiente de información", color: "bg-amber-50 text-amber-800" },
  RECHAZADA: { label: "Rechazada", color: "bg-red-50 text-red-700" },
  COMPLETADA: { label: "Completada", color: "bg-emerald-50 text-emerald-700" },
  CANCELADA: { label: "Cancelada", color: "bg-gray-200 text-gray-600" },
  HISTORICO: { label: "Histórico", color: "bg-violet-50 text-violet-700" },
};

/** Estados operativos (etapa). Se derivan de la definición del circuito. */
export const OPERATIONAL_STATUS: Record<string, string> = {
  BORRADOR: "Borrador",
  PENDIENTE_VALIDACION: "Pendiente de validación",
  PENDIENTE_APROBACION: "Pendiente de aprobación",
  PENDIENTE_INFORMACION: "Pendiente de información",
  EN_REVISION: "En revisión",
  APROBADA: "Aprobada",
  RECHAZADA: "Rechazada",
  PENDIENTE_COORDINACION_LOGISTICA: "Pendiente de coordinación logística",
  PENDIENTE_RETIRO: "Pendiente de retiro",
  MERCADERIA_EN_TRANSITO: "Mercadería en tránsito",
  PENDIENTE_INGRESO_FABRICA: "Pendiente de ingreso a fábrica",
  MERCADERIA_RECIBIDA: "Mercadería recibida",
  PENDIENTE_FACTURACION: "Pendiente de facturación",
  NC_EMITIDA: "Nota de crédito emitida",
  PENDIENTE_REFACTURACION: "Pendiente de refacturación",
  COMPLETADA: "Completada",
  CANCELADA: "Cancelada",
};

export const LOGISTICS_STATUS: Record<string, string> = {
  PENDIENTE_COORDINACION: "Pendiente de coordinación",
  RETIRO_COORDINADO: "Retiro coordinado",
  PENDIENTE_RETIRO: "Pendiente de retiro",
  RETIRO_REALIZADO: "Retiro realizado",
  EN_TRANSITO: "En tránsito",
  RECIBIDO_PARCIAL: "Recibido parcialmente",
  RECIBIDO_TOTAL: "Recibido completamente",
  INCIDENCIA: "Incidencia logística",
};

export const ORIGINS: Record<string, string> = {
  RECLAMO_CLIENTE: "Reclamo del cliente",
  DETECCION_INTERNA: "Detección interna",
  NECESIDAD_COMERCIAL_ADMIN: "Necesidad comercial / administrativa",
};
export const PRIORITIES: Record<string, string> = { BAJA: "Baja", MEDIA: "Media", ALTA: "Alta", URGENTE: "Urgente" };
export const DOC_TYPES: Record<string, string> = { FC: "Factura", FCE: "Factura de Crédito Electrónica", ND: "Nota de débito", REM: "Remito" };
export const ATTACHMENT_CATEGORIES: Record<string, string> = {
  FACTURA: "Factura", REMITO: "Remito", FOTOGRAFIA: "Fotografía", EVIDENCIA: "Evidencia del reclamo",
  CORREO: "Correo electrónico", ACUERDO: "Acuerdo comercial", PLANILLA: "Archivo Excel", NC: "Comprobante NC",
  DOCUMENTACION: "Documentación complementaria",
};
export const QUALITY_STATUS: Record<string, string> = {
  ABIERTO: "Abierto", EN_ANALISIS: "En análisis", ACCIONES_EN_CURSO: "Acciones en curso", VERIFICACION: "Verificación de efectividad", CERRADO: "Cerrado",
};
export const ALLOWED_UPLOAD_MIME = [
  "application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "message/rfc822", "application/vnd.ms-outlook",
];
export const ALLOWED_UPLOAD_EXT = [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".heic", ".xlsx", ".xls", ".csv", ".docx", ".eml", ".msg"];

export const WITHDRAWAL_MISMATCH_MSG = "El motivo elegido no corresponde al tipo de movimiento indicado. Por favor, corrija la selección.";
