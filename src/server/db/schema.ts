/**
 * Modelo de datos — ELEMENTO | Gestión de Notas de Crédito
 * PostgreSQL + Drizzle ORM. Importes y cantidades en NUMERIC (nunca float).
 */
import {
  pgTable, uuid, text, varchar, integer, boolean, timestamp, numeric, date, jsonb,
  primaryKey, uniqueIndex, index, bigint, serial,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const money = (name: string) => numeric(name, { precision: 18, scale: 2 });
const qty = (name: string) => numeric(name, { precision: 18, scale: 4 });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => ts("created_at").notNull().default(sql`clock_timestamp()`);

/* ───────────── Organización, usuarios y seguridad ───────────── */

export const departments = pgTable("departments", {
  id: id(),
  code: varchar("code", { length: 40 }).notNull().unique(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
});

export const users = pgTable("users", {
  id: id(),
  username: varchar("username", { length: 60 }).notNull().unique(),
  email: varchar("email", { length: 200 }).notNull().unique(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  position: text("position"),
  managerId: uuid("manager_id"),
  isActive: boolean("is_active").notNull().default(true),
  isLocked: boolean("is_locked").notNull().default(false),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: ts("locked_until"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  isDemo: boolean("is_demo").notNull().default(false),
  externalId: text("external_id"), // futuro: objectId de Entra ID
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const roles = pgTable("roles", {
  id: id(),
  code: varchar("code", { length: 60 }).notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").notNull().default(false),
});

export const permissions = pgTable("permissions", {
  id: id(),
  code: varchar("code", { length: 80 }).notNull().unique(),
  module: text("module").notNull(),
  description: text("description").notNull(),
});

export const rolePermissions = pgTable("role_permissions", {
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  permissionId: uuid("permission_id").notNull().references(() => permissions.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })]);

export const userRoles = pgTable("user_roles", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

/** Permisos específicos adicionales por usuario (además de los heredados por rol). */
export const userPermissions = pgTable("user_permissions", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  permissionId: uuid("permission_id").notNull().references(() => permissions.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.permissionId] })]);

export const sessions = pgTable("sessions", {
  id: varchar("id", { length: 128 }).primaryKey(), // SHA-256 del token; el token en claro solo vive en la cookie
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts("expires_at").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const passwordResets = pgTable("password_resets", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: createdAt(),
});

export const accessLogs = pgTable("access_logs", {
  id: id(),
  userId: uuid("user_id").references(() => users.id),
  username: text("username").notNull(),
  event: varchar("event", { length: 40 }).notNull(), // LOGIN_OK | LOGIN_FAIL | LOGOUT | LOCKED | PASSWORD_RESET
  ip: text("ip"),
  userAgent: text("user_agent"),
  detail: text("detail"),
  createdAt: createdAt(),
}, (t) => [index("access_logs_created_idx").on(t.createdAt)]);

export const delegations = pgTable("delegations", {
  id: id(),
  fromUserId: uuid("from_user_id").notNull().references(() => users.id),
  toUserId: uuid("to_user_id").notNull().references(() => users.id),
  startsAt: date("starts_at").notNull(),
  endsAt: date("ends_at").notNull(),
  reason: text("reason"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

/* ───────────── Maestros ───────────── */

export const companies = pgTable("companies", {
  id: id(),
  code: varchar("code", { length: 10 }).notNull().unique(), // STS | RIAG
  name: text("name").notNull(),
  cuit: varchar("cuit", { length: 13 }),
  sapCompanyDb: text("sap_company_db"),
  isActive: boolean("is_active").notNull().default(true),
});

export const customers = pgTable("customers", {
  id: id(),
  code: varchar("code", { length: 30 }).notNull().unique(), // CardCode SAP
  cuit: varchar("cuit", { length: 13 }).notNull(),
  businessName: text("business_name").notNull(),
  tradeName: text("trade_name"),
  email: text("email"),
  phone: text("phone"),
  isActive: boolean("is_active").notNull().default(true),
  source: varchar("source", { length: 10 }).notNull().default("LOCAL"), // LOCAL | IMPORT | SAP
  createdAt: createdAt(),
}, (t) => [index("customers_cuit_idx").on(t.cuit)]);

export const customerAddresses = pgTable("customer_addresses", {
  id: id(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  label: text("label").notNull().default("Principal"),
  street: text("street").notNull(),
  city: text("city"),
  province: text("province"),
  postalCode: text("postal_code"),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
});

/** VENDEDOR | ANALISTA | CTA_CTE — asignación de personal a cada cliente. */
export const customerAssignments = pgTable("customer_assignments", {
  id: id(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  kind: varchar("kind", { length: 20 }).notNull(),
}, (t) => [uniqueIndex("customer_assign_uq").on(t.customerId, t.kind, t.userId)]);

export const products = pgTable("products", {
  id: id(),
  code: varchar("code", { length: 40 }).notNull().unique(),
  description: text("description").notNull(),
  uom: varchar("uom", { length: 10 }).notNull().default("PAR"),
  isBatchManaged: boolean("is_batch_managed").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
});

export const warehouses = pgTable("warehouses", {
  id: id(),
  code: varchar("code", { length: 10 }).notNull().unique(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
});

/** Comprobantes de origen (facturas, FCE, remitos). Clave natural: sociedad+tipo+letra+PV+número. */
export const sourceDocuments = pgTable("source_documents", {
  id: id(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  docType: varchar("doc_type", { length: 6 }).notNull(), // FC | FCE | ND | REM
  letter: varchar("letter", { length: 1 }).notNull().default("A"),
  pointOfSale: integer("point_of_sale").notNull(),
  number: integer("number").notNull(),
  issueDate: date("issue_date").notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("ARS"),
  total: money("total").notNull().default("0"),
  sapDocEntry: integer("sap_doc_entry"),
  source: varchar("source", { length: 10 }).notNull().default("LOCAL"),
}, (t) => [uniqueIndex("source_doc_uq").on(t.companyId, t.docType, t.letter, t.pointOfSale, t.number),
  index("source_doc_customer_idx").on(t.customerId)]);

export const sourceDocumentLines = pgTable("source_document_lines", {
  id: id(),
  sourceDocumentId: uuid("source_document_id").notNull().references(() => sourceDocuments.id, { onDelete: "cascade" }),
  lineNum: integer("line_num").notNull(),
  productId: uuid("product_id").notNull().references(() => products.id),
  quantity: qty("quantity").notNull(),
  unitPrice: money("unit_price").notNull(),
  discountPct: numeric("discount_pct", { precision: 7, scale: 4 }).notNull().default("0"),
  priceList: text("price_list"),
  warehouseCode: varchar("warehouse_code", { length: 10 }),
});

/* ───────────── Motivos y workflows ───────────── */

export const workflows = pgTable("workflows", {
  id: id(),
  code: varchar("code", { length: 60 }).notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: createdAt(),
});

export const workflowVersions = pgTable("workflow_versions", {
  id: id(),
  workflowId: uuid("workflow_id").notNull().references(() => workflows.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  status: varchar("status", { length: 12 }).notNull().default("BORRADOR"), // BORRADOR | PUBLICADA | ARCHIVADA
  definition: jsonb("definition").notNull(),
  notes: text("notes"),
  createdBy: uuid("created_by").references(() => users.id),
  publishedAt: ts("published_at"),
  publishedBy: uuid("published_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("wf_version_uq").on(t.workflowId, t.version)]);

/** Proyección relacional de las etapas de cada versión publicada (para reportes y auditoría). */
export const workflowStages = pgTable("workflow_stages", {
  id: id(),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id, { onDelete: "cascade" }),
  key: varchar("key", { length: 60 }).notNull(),
  name: text("name").notNull(),
  type: varchar("type", { length: 30 }).notNull(),
  orderIndex: integer("order_index").notNull(),
  responsibleKey: varchar("responsible_key", { length: 60 }),
  slaHours: integer("sla_hours"),
}, (t) => [uniqueIndex("wf_stage_uq").on(t.workflowVersionId, t.key)]);

export const workflowTransitions = pgTable("workflow_transitions", {
  id: id(),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id, { onDelete: "cascade" }),
  fromKey: varchar("from_key", { length: 60 }).notNull(),
  action: varchar("action", { length: 30 }).notNull(),
  toKey: varchar("to_key", { length: 60 }).notNull(),
  condition: jsonb("condition"),
  priority: integer("priority").notNull().default(0),
});

/** Reglas generales de derivación/validación asociadas a una versión (ej. compatibilidad de retiro). */
export const workflowRules = pgTable("workflow_rules", {
  id: id(),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 30 }).notNull(),
  config: jsonb("config").notNull(),
});

/** Responsables configurables (ej. «Gerencia Comercial — ref. HV»). El código nunca usa personas fijas. */
export const responsibles = pgTable("responsibles", {
  id: id(),
  key: varchar("key", { length: 60 }).notNull().unique(),
  label: text("label").notNull(),
  referenceNote: text("reference_note"),
  roleId: uuid("role_id").references(() => roles.id),
  userId: uuid("user_id").references(() => users.id),
});

export const creditNoteReasons = pgTable("credit_note_reasons", {
  id: id(),
  code: varchar("code", { length: 4 }).notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  usageHelp: text("usage_help").notNull(),
  workflowId: uuid("workflow_id").references(() => workflows.id),
  /** REQUERIDO | PERMITIDO | NO_PERMITIDO | EVALUAR */
  withdrawalRule: varchar("withdrawal_rule", { length: 15 }).notNull().default("PERMITIDO"),
  requiresDocument: boolean("requires_document").notNull().default(true),
  requiresItemsWhenPartial: boolean("requires_items_when_partial").notNull().default(true),
  requiredFields: jsonb("required_fields").notNull().default(sql`'[]'::jsonb`),
  itemFields: jsonb("item_fields").notNull().default(sql`'[]'::jsonb`),
  referenceWarehouse: text("reference_warehouse"),
  billingCondition: text("billing_condition"),
  autoObserverKinds: jsonb("auto_observer_kinds").notNull().default(sql`'["VENDEDOR","ANALISTA","CTA_CTE"]'::jsonb`),
  createsQualityCase: boolean("creates_quality_case").notNull().default(false),
  isEnabled: boolean("is_enabled").notNull().default(true),
  pendingNote: text("pending_note"),
  sortOrder: integer("sort_order").notNull().default(0),
});

/* ───────────── Tickets ───────────── */

export const tickets = pgTable("tickets", {
  id: id(),
  number: varchar("number", { length: 30 }).notNull().unique(),
  year: integer("year").notNull(),
  seq: integer("seq").notNull(),
  /** Estado general: BORRADOR | EN_PROCESO | PENDIENTE_INFORMACION | RECHAZADA | COMPLETADA | CANCELADA */
  status: varchar("status", { length: 30 }).notNull().default("BORRADOR"),
  /** Estado operativo derivado de la etapa (ej. PENDIENTE_APROBACION, MERCADERIA_EN_TRANSITO). */
  operationalStatus: varchar("operational_status", { length: 40 }).notNull().default("BORRADOR"),
  currentStageKey: varchar("current_stage_key", { length: 60 }),
  currentStageName: text("current_stage_name"),
  currentAssigneeId: uuid("current_assignee_id").references(() => users.id),
  stageStartedAt: ts("stage_started_at"),
  stageDueAt: ts("stage_due_at"),
  dueAt: ts("due_at"),
  requesterId: uuid("requester_id").notNull().references(() => users.id),
  requesterDepartmentId: uuid("requester_department_id").references(() => departments.id),
  origin: varchar("origin", { length: 30 }).notNull(), // RECLAMO_CLIENTE | DETECCION_INTERNA | NECESIDAD_COMERCIAL_ADMIN
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  salespersonId: uuid("salesperson_id").references(() => users.id),
  analystId: uuid("analyst_id").references(() => users.id),
  sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id),
  docType: varchar("doc_type", { length: 6 }),
  docLetter: varchar("doc_letter", { length: 1 }),
  docPointOfSale: integer("doc_point_of_sale"),
  docNumber: integer("doc_number"),
  docDate: date("doc_date"),
  reasonId: uuid("reason_id").notNull().references(() => creditNoteReasons.id),
  description: text("description").notNull(),
  withdrawal: boolean("withdrawal").notNull().default(false),
  scope: varchar("scope", { length: 10 }).notNull().default("TOTAL"), // TOTAL | PARCIAL
  priority: varchar("priority", { length: 10 }).notNull().default("MEDIA"),
  estimatedAmount: money("estimated_amount"),
  currency: varchar("currency", { length: 3 }).notNull().default("ARS"),
  requiresLogistics: boolean("requires_logistics").notNull().default(false),
  workflowVersionId: uuid("workflow_version_id").references(() => workflowVersions.id),
  finalRejection: boolean("final_rejection").notNull().default(false),
  finalRejectionReason: text("final_rejection_reason"),
  cancelReason: text("cancel_reason"),
  rebillDocument: text("rebill_document"),
  rebillDate: date("rebill_date"),
  infoWaitMs: bigint("info_wait_ms", { mode: "number" }).notNull().default(0),
  isHistorical: boolean("is_historical").notNull().default(false),
  legacyNumber: text("legacy_number"),
  closedAt: ts("closed_at"),
  rowVersion: integer("row_version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [
  index("tickets_status_idx").on(t.status),
  index("tickets_customer_idx").on(t.customerId),
  index("tickets_requester_idx").on(t.requesterId),
  index("tickets_assignee_idx").on(t.currentAssigneeId),
  index("tickets_reason_idx").on(t.reasonId),
  index("tickets_doc_idx").on(t.companyId, t.docType, t.docLetter, t.docPointOfSale, t.docNumber),
]);

export const ticketItems = pgTable("ticket_items", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  productId: uuid("product_id").references(() => products.id),
  productCode: varchar("product_code", { length: 40 }).notNull(),
  description: text("description"),
  uom: varchar("uom", { length: 10 }),
  qtyInvoiced: qty("qty_invoiced"),
  qtyClaimed: qty("qty_claimed").notNull(),
  qtyToReturn: qty("qty_to_return"),
  qtyPickedUp: qty("qty_picked_up"),
  qtyReceived: qty("qty_received"),
  unitPriceOriginal: money("unit_price_original"),
  unitPriceCorrect: money("unit_price_correct"),
  priceList: text("price_list"),
  commercialPriority: text("commercial_priority"),
  discountOriginal: numeric("discount_original", { precision: 7, scale: 4 }),
  discountCorrect: numeric("discount_correct", { precision: 7, scale: 4 }),
  estimatedAmount: money("estimated_amount"),
  commercialAgreement: text("commercial_agreement"),
  batch: text("batch"),
  warehouseCode: varchar("warehouse_code", { length: 10 }),
  notes: text("notes"),
});

export const ticketAttachments = pgTable("ticket_attachments", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storageKey: text("storage_key").notNull(),
  category: varchar("category", { length: 30 }).notNull().default("DOCUMENTACION"),
  context: varchar("context", { length: 30 }), // SOLICITUD | RETIRO | RECEPCION | FACTURACION | CALIDAD
  uploadedBy: uuid("uploaded_by").notNull().references(() => users.id),
  createdAt: createdAt(),
});

export const ticketComments = pgTable("ticket_comments", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").references(() => users.id),
  kind: varchar("kind", { length: 20 }).notNull().default("COMENTARIO"), // COMENTARIO | SOLICITUD_INFO | RESPUESTA_INFO | DECISION | SISTEMA
  body: text("body").notNull(),
  mentions: jsonb("mentions").notNull().default(sql`'[]'::jsonb`),
  createdAt: createdAt(),
}, (t) => [index("comments_ticket_idx").on(t.ticketId)]);

export const ticketObservers = pgTable("ticket_observers", {
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id),
  source: varchar("source", { length: 10 }).notNull().default("MANUAL"), // AUTO | MANUAL
  addedAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.ticketId, t.userId] })]);

/** Historial inmutable del caso (línea de tiempo). */
export const ticketHistory = pgTable("ticket_history", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id),
  action: varchar("action", { length: 40 }).notNull(),
  description: text("description").notNull(),
  fromStage: varchar("from_stage", { length: 60 }),
  toStage: varchar("to_stage", { length: 60 }),
  data: jsonb("data"),
  createdAt: createdAt(),
}, (t) => [index("history_ticket_idx").on(t.ticketId, t.createdAt)]);

/* ───────────── Ejecución del workflow ───────────── */

export const workflowInstances = pgTable("workflow_instances", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  workflowVersionId: uuid("workflow_version_id").notNull().references(() => workflowVersions.id),
  status: varchar("status", { length: 15 }).notNull().default("ACTIVA"), // ACTIVA | FINALIZADA | CANCELADA
  startedAt: createdAt(),
  endedAt: ts("ended_at"),
}, (t) => [uniqueIndex("wf_instance_ticket_uq").on(t.ticketId)]);

/** Cada ingreso a una etapa genera una tarea (instancia de etapa). */
export const tasks = pgTable("tasks", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  instanceId: uuid("instance_id").notNull().references(() => workflowInstances.id, { onDelete: "cascade" }),
  stageKey: varchar("stage_key", { length: 60 }).notNull(),
  stageName: text("stage_name").notNull(),
  stageType: varchar("stage_type", { length: 30 }).notNull(),
  responsibleKey: varchar("responsible_key", { length: 60 }),
  roleCode: varchar("role_code", { length: 60 }),
  assigneeId: uuid("assignee_id").references(() => users.id),
  status: varchar("status", { length: 15 }).notNull().default("ABIERTA"), // ABIERTA | EN_ESPERA | COMPLETADA | CANCELADA
  outcome: varchar("outcome", { length: 30 }),
  dueAt: ts("due_at"),
  waitMs: bigint("wait_ms", { mode: "number" }).notNull().default(0),
  waitStartedAt: ts("wait_started_at"),
  remindedAt: ts("reminded_at"),
  escalatedAt: ts("escalated_at"),
  completedAt: ts("completed_at"),
  completedBy: uuid("completed_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  index("tasks_assignee_idx").on(t.assigneeId, t.status),
  index("tasks_ticket_idx").on(t.ticketId),
  index("tasks_role_idx").on(t.roleCode, t.status),
]);

export const approvals = pgTable("approvals", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => tasks.id),
  stageKey: varchar("stage_key", { length: 60 }).notNull(),
  approverId: uuid("approver_id").notNull().references(() => users.id),
  onBehalfOfId: uuid("on_behalf_of_id").references(() => users.id),
  decision: varchar("decision", { length: 12 }).notNull(), // APROBADA | RECHAZADA
  comment: text("comment"),
  isFinalRejection: boolean("is_final_rejection").notNull().default(false),
  invalidated: boolean("invalidated").notNull().default(false),
  invalidatedAt: ts("invalidated_at"),
  invalidatedReason: text("invalidated_reason"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("approvals_task_uq").on(t.taskId)]); // evita doble ejecución de una aprobación

export const informationRequests = pgTable("information_requests", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => tasks.id),
  requestedBy: uuid("requested_by").notNull().references(() => users.id),
  requestedTo: uuid("requested_to").notNull().references(() => users.id),
  question: text("question").notNull(),
  response: text("response"),
  respondedBy: uuid("responded_by").references(() => users.id),
  status: varchar("status", { length: 12 }).notNull().default("PENDIENTE"), // PENDIENTE | RESPONDIDA | CANCELADA
  requestedAt: createdAt(),
  respondedAt: ts("responded_at"),
});

/* ───────────── Logística, recepción, facturación ───────────── */

export const logisticsOperations = pgTable("logistics_operations", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  responsibleId: uuid("responsible_id").references(() => users.id),
  needsPickup: boolean("needs_pickup").notNull().default(true),
  address: text("address"),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  scheduledDate: date("scheduled_date"),
  carrier: text("carrier"),
  /** PENDIENTE_COORDINACION | RETIRO_COORDINADO | PENDIENTE_RETIRO | RETIRO_REALIZADO | EN_TRANSITO | RECIBIDO_PARCIAL | RECIBIDO_TOTAL | INCIDENCIA */
  status: varchar("status", { length: 30 }).notNull().default("PENDIENTE_COORDINACION"),
  pickedUpAt: date("picked_up_at"),
  receivedAt: date("received_at"),
  incidents: text("incidents"),
  observations: text("observations"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("logistics_ticket_uq").on(t.ticketId)]);

export const goodsReceipts = pgTable("goods_receipts", {
  id: id(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  warehouseId: uuid("warehouse_id").references(() => warehouses.id),
  hasStockMovement: boolean("has_stock_movement").notNull(),
  isPartial: boolean("is_partial").notNull().default(false),
  receivedBy: uuid("received_by").notNull().references(() => users.id),
  receivedAt: ts("received_at").notNull().default(sql`clock_timestamp()`),
  notes: text("notes"),
  sapInventoryDoc: text("sap_inventory_doc"),
});

export const goodsReceiptItems = pgTable("goods_receipt_items", {
  id: id(),
  receiptId: uuid("receipt_id").notNull().references(() => goodsReceipts.id, { onDelete: "cascade" }),
  ticketItemId: uuid("ticket_item_id").notNull().references(() => ticketItems.id),
  qtyReceived: qty("qty_received").notNull(),
  warehouseCode: varchar("warehouse_code", { length: 10 }),
  notes: text("notes"),
});

export const creditNotes = pgTable("credit_notes", {
  id: id(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  docType: varchar("doc_type", { length: 6 }).notNull().default("NC"),
  letter: varchar("letter", { length: 1 }).notNull(),
  pointOfSale: integer("point_of_sale").notNull(),
  number: integer("number").notNull(),
  issueDate: date("issue_date").notNull(),
  amount: money("amount").notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("ARS"),
  referenceDocument: text("reference_document"),
  sapDocEntry: integer("sap_doc_entry"),
  pdfAttachmentId: uuid("pdf_attachment_id").references(() => ticketAttachments.id),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("credit_note_uq").on(t.companyId, t.docType, t.letter, t.pointOfSale, t.number)]); // evita doble emisión

export const ticketCreditNotes = pgTable("ticket_credit_notes", {
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  creditNoteId: uuid("credit_note_id").notNull().references(() => creditNotes.id),
}, (t) => [primaryKey({ columns: [t.ticketId, t.creditNoteId] })]);

/* ───────────── Calidad ───────────── */

export const qualityCases = pgTable("quality_cases", {
  id: id(),
  number: varchar("number", { length: 30 }).notNull().unique(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  productCodes: text("product_codes"),
  description: text("description"),
  batch: text("batch"),
  qtyClaimed: qty("qty_claimed"),
  qtyReceived: qty("qty_received"),
  defectType: text("defect_type"),
  analysisDepartment: text("analysis_department"),
  rootCause: text("root_cause"),
  investigationResult: text("investigation_result"),
  responsibleId: uuid("responsible_id").references(() => users.id),
  status: varchar("status", { length: 20 }).notNull().default("ABIERTO"), // ABIERTO | EN_ANALISIS | ACCIONES_EN_CURSO | VERIFICACION | CERRADO
  effectivenessVerified: boolean("effectiveness_verified"),
  effectivenessNotes: text("effectiveness_notes"),
  closedAt: ts("closed_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("quality_ticket_uq").on(t.ticketId)]);

export const correctiveActions = pgTable("corrective_actions", {
  id: id(),
  qualityCaseId: uuid("quality_case_id").notNull().references(() => qualityCases.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 12 }).notNull(), // CORRECTIVA | PREVENTIVA
  description: text("description").notNull(),
  department: text("department"),
  responsibleId: uuid("responsible_id").references(() => users.id),
  dueDate: date("due_date"),
  status: varchar("status", { length: 15 }).notNull().default("PENDIENTE"), // PENDIENTE | EN_CURSO | CUMPLIDA | VENCIDA
  closedAt: ts("closed_at"),
  createdAt: createdAt(),
});

/* ───────────── Notificaciones ───────────── */

export const notifications = pgTable("notifications", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  ticketId: uuid("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
  event: varchar("event", { length: 40 }).notNull(),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  readAt: ts("read_at"),
  createdAt: createdAt(),
}, (t) => [index("notifications_user_idx").on(t.userId, t.readAt)]);

export const notificationQueue = pgTable("notification_queue", {
  id: id(),
  channel: varchar("channel", { length: 10 }).notNull().default("EMAIL"),
  toAddress: text("to_address").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  status: varchar("status", { length: 12 }).notNull().default("PENDIENTE"), // PENDIENTE | ENVIADO | ERROR | DESCARTADO
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  nextAttemptAt: ts("next_attempt_at").notNull().defaultNow(),
  sentAt: ts("sent_at"),
  createdAt: createdAt(),
}, (t) => [index("queue_status_idx").on(t.status, t.nextAttemptAt)]);

export const notificationTemplates = pgTable("notification_templates", {
  id: id(),
  event: varchar("event", { length: 40 }).notNull().unique(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  emailEnabled: boolean("email_enabled").notNull().default(true),
  inAppEnabled: boolean("in_app_enabled").notNull().default(true),
});

/* ───────────── SLA y calendario ───────────── */

export const slaConfigurations = pgTable("sla_configurations", {
  id: id(),
  name: text("name").notNull(),
  reasonId: uuid("reason_id").references(() => creditNoteReasons.id),
  stageType: varchar("stage_type", { length: 30 }),
  stageKey: varchar("stage_key", { length: 60 }),
  priority: varchar("priority", { length: 10 }),
  departmentId: uuid("department_id").references(() => departments.id),
  businessHours: integer("business_hours").notNull(), // horas hábiles
  warnPercent: integer("warn_percent").notNull().default(75),
  escalate: boolean("escalate").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
});

export const holidays = pgTable("holidays", {
  id: id(),
  date: date("date").notNull().unique(),
  description: text("description").notNull(),
});

/* ───────────── Configuración, integración y auditoría ───────────── */

export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 80 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const counters = pgTable("counters", {
  key: varchar("key", { length: 40 }).primaryKey(),
  value: integer("value").notNull().default(0),
});

export const integrationSettings = pgTable("integration_settings", {
  id: id(),
  provider: varchar("provider", { length: 30 }).notNull(), // SAP_B1
  companyCode: varchar("company_code", { length: 10 }), // STS | RIAG
  key: varchar("key", { length: 60 }).notNull(),
  value: jsonb("value").notNull(), // nunca credenciales: estas viven en variables de entorno
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("integration_settings_uq").on(t.provider, t.companyCode, t.key)]);

export const integrationJobs = pgTable("integration_jobs", {
  id: id(),
  provider: varchar("provider", { length: 30 }).notNull(),
  operation: varchar("operation", { length: 60 }).notNull(),
  companyCode: varchar("company_code", { length: 10 }),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull().unique(),
  status: varchar("status", { length: 12 }).notNull().default("PENDIENTE"), // PENDIENTE | OK | ERROR
  payload: jsonb("payload"),
  result: jsonb("result"),
  attempts: integer("attempts").notNull().default(0),
  error: text("error"),
  ticketId: uuid("ticket_id").references(() => tickets.id),
  createdAt: createdAt(),
  finishedAt: ts("finished_at"),
});

export const integrationLogs = pgTable("integration_logs", {
  id: serial("id").primaryKey(),
  jobId: uuid("job_id").references(() => integrationJobs.id, { onDelete: "cascade" }),
  level: varchar("level", { length: 8 }).notNull(),
  message: text("message").notNull(),
  data: jsonb("data"),
  createdAt: createdAt(),
});

export const auditLogs = pgTable("audit_logs", {
  id: id(),
  userId: uuid("user_id").references(() => users.id),
  action: varchar("action", { length: 60 }).notNull(),
  entity: varchar("entity", { length: 60 }).notNull(),
  entityId: text("entity_id"),
  oldValue: jsonb("old_value"),
  newValue: jsonb("new_value"),
  justification: text("justification"),
  ip: text("ip"),
  createdAt: createdAt(),
}, (t) => [index("audit_entity_idx").on(t.entity, t.entityId), index("audit_created_idx").on(t.createdAt)]);
