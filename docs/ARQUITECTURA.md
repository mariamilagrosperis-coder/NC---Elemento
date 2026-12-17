# Arquitectura técnica

## Visión general

```mermaid
flowchart LR
  subgraph Usuarios
    U1[Navegador / PWA<br/>PC, tablet, celular]
  end
  subgraph App["Aplicación Next.js (Vercel o servidor propio)"]
    UI[Pantallas React<br/>Server Components]
    SA[Acciones de servidor<br/>+ API /api/*]
    MW[Middleware de sesión]
    subgraph Dominio
      AUTH[Auth + permisos<br/>+ visibilidad]
      WF[Motor de workflows]
      SVC[Servicios: solicitudes, logística,<br/>recepción, facturación, calidad, SLA]
      NOT[Notificaciones + cola de correo]
      ERP[Capa ERP desacoplada]
    end
  end
  DB[(PostgreSQL<br/>Neon / propio)]
  ST[(Adjuntos privados<br/>disco local o S3/R2/MinIO)]
  M365[Microsoft 365<br/>Graph sendMail]
  SAP[SAP B1 Service Layer<br/>STS / RIAG]
  CRON[Vercel Cron o worker]

  U1 --> MW --> UI --> SA --> AUTH & WF & SVC
  WF --> SVC --> NOT
  SVC --> DB
  WF --> DB
  SA --> ST
  NOT --> M365
  ERP -. "Fase 3 lectura / Fase 4 borradores" .-> SAP
  CRON --> NOT
  CRON --> WF
```

| Capa | Tecnología | Decisión |
|---|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS | Renderizado en servidor: los datos nunca llegan al navegador sin pasar por los filtros de permisos |
| Backend | Acciones de servidor + rutas API en el mismo proyecto | Un solo despliegue; los servicios de dominio son módulos TypeScript independientes de Next (se prueban sin la interfaz) |
| Base de datos | PostgreSQL + Drizzle ORM | Equivalente a Prisma pero sin binarios de motor: funciona igual en Vercel, Docker y servidores Windows/Linux propios |
| Autenticación | Sesiones en base de datos con token aleatorio (cookie `httpOnly`, `SameSite=Lax`, `Secure` en producción), contraseñas con bcrypt (12 rondas) | Patrón recomendado por OWASP; revocación inmediata al bloquear o dar de baja un usuario. Campo `external_id` preparado para Entra ID |
| Gráficos | Recharts | Barras y líneas con tooltip y drill-down al listado filtrado |
| Editor de circuitos | React Flow (`@xyflow/react`) | Nodos y conexiones arrastrables |
| Adjuntos | Interfaz `Storage` con disco local o S3 compatible | En Vercel el disco es efímero: usar S3/R2/MinIO |
| Correo | Interfaz `Mailer`: registro en consola o Microsoft Graph (client credentials) | Cola persistente con reintentos exponenciales |
| Tareas programadas | `/api/cron/tick` (Vercel Cron) o `npm run worker` | Recordatorios, vencimientos, escalamientos, cola de correo |

## Motor de workflows

Los circuitos **no** están programados como `if` dispersos: cada circuito es una definición JSON versionada (`workflow_versions.definition`) que el motor interpreta.

```ts
type WorkflowDef = {
  start: string;
  stages: StageDef[];       // key, name, type, responsibleKey | assignTo, operationalStatus, slaHours, allowInfoRequest, reapproveOnChange…
  transitions: TransitionDef[]; // from, on (resultado), to, when (condición opcional)
  billingRequires?: { approvals?: boolean; reception?: boolean };
};
```

* **Tipos de nodo:** Inicio, Validación, Aprobación, Solicitud de información, Condición, Tarea manual, Tarea logística, Recepción de mercadería, Facturación, Refacturación, Notificación, Integración externa, Control de calidad y Cierre. Los automáticos (Inicio, Condición, Notificación, Integración, Calidad y Cierre) se resuelven en cadena sin intervención humana.
* **Resultados** que disparan transiciones: `APROBADA`, `RECHAZADA`, `VALIDADA`, `COMPLETADA`, `RECEPCION_TOTAL`, `RECEPCION_PARCIAL`, `NC_EMITIDA`, `AUTO`.
* **Condiciones** declarativas: `{"field":"requiresLogistics","op":"truthy"}`, combinables con `all`, `any` y `not`. Campos: `withdrawal`, `requiresLogistics`, `scope`, `priority`, `estimatedAmount`, `reasonCode`, `companyCode`.
* **Versionado:** publicar una versión archiva la anterior. Cada ticket guarda `workflow_version_id` al iniciarse y conserva ese circuito hasta el final.
* **Responsables:** las etapas apuntan a una clave de la tabla `responsibles` (por ejemplo `GER_COMERCIAL`), que el administrador vincula a un usuario o a un rol. Las referencias del documento TO BE (HV, GL, FS, Ari, Fran) existen solo como notas de configuración.
* **Garantías:** cada ingreso a etapa crea una `task`. Una acción solo se ejecuta si la tarea está `ABIERTA` y es la etapa vigente; la actualización es condicional (`WHERE status='ABIERTA'`), las aprobaciones tienen índice único por tarea y el ticket se bloquea (`SELECT … FOR UPDATE`) durante la transición. Así se evita la doble ejecución.
* **Rechazo:** si el circuito no define una transición `RECHAZADA`, el motor aplica el criterio actual: rechazo definitivo y el solicitante cancela la solicitud. Las correcciones se piden con «Solicitar información».
* **Información adicional:** la tarea pasa a `EN_ESPERA`, el ticket a `PENDIENTE_INFORMACION`, y el tiempo de espera se acumula aparte (`tasks.wait_ms`, `tickets.info_wait_ms`). Al responder se vuelve a la misma etapa, o a la primera aprobación invalidada si cambiaron datos relevantes.
* **Condición para emitir la NC:** `billingBlockers()` verifica, además del circuito, que haya aprobaciones vigentes (no invalidadas), recepción confirmada cuando corresponde, revisión completa si la recepción fue parcial y que no queden consultas abiertas.

## Modelo de datos

54 tablas. Importes en `NUMERIC(18,2)` y cantidades en `NUMERIC(18,4)`. Claves UUID, `created_at` con `clock_timestamp()`.

```mermaid
erDiagram
  users ||--o{ user_roles : tiene
  roles ||--o{ user_roles : ""
  roles ||--o{ role_permissions : ""
  permissions ||--o{ role_permissions : ""
  users ||--o{ user_permissions : ""
  departments ||--o{ users : sector
  users ||--o{ sessions : ""
  users ||--o{ delegations : "titular / delegado"
  customers ||--o{ customer_addresses : ""
  customers ||--o{ customer_assignments : "vendedor / analista / cta cte"
  companies ||--o{ source_documents : emite
  customers ||--o{ source_documents : ""
  source_documents ||--o{ source_document_lines : ""
  products ||--o{ source_document_lines : ""
  workflows ||--o{ workflow_versions : versiones
  workflow_versions ||--o{ workflow_stages : proyeccion
  workflow_versions ||--o{ workflow_transitions : proyeccion
  workflow_versions ||--o{ workflow_rules : ""
  workflows ||--o{ credit_note_reasons : circuito
  roles ||--o{ responsibles : ""
  credit_note_reasons ||--o{ tickets : motivo
  customers ||--o{ tickets : ""
  companies ||--o{ tickets : sociedad
  workflow_versions ||--o{ tickets : "version fijada"
  tickets ||--o{ ticket_items : ""
  tickets ||--o{ ticket_attachments : ""
  tickets ||--o{ ticket_comments : ""
  tickets ||--o{ ticket_observers : ""
  tickets ||--o{ ticket_history : "historial inmutable"
  tickets ||--|| workflow_instances : ""
  workflow_instances ||--o{ tasks : "etapas ejecutadas"
  tasks ||--o| approvals : "1 decision por tarea"
  tasks ||--o{ information_requests : ""
  tickets ||--o| logistics_operations : ""
  tickets ||--o{ goods_receipts : ""
  goods_receipts ||--o{ goods_receipt_items : ""
  ticket_items ||--o{ goods_receipt_items : ""
  tickets ||--o{ ticket_credit_notes : ""
  credit_notes ||--o{ ticket_credit_notes : ""
  tickets ||--o| quality_cases : ""
  quality_cases ||--o{ corrective_actions : ""
  users ||--o{ notifications : ""
  integration_jobs ||--o{ integration_logs : ""
```

Tablas de soporte: `notification_queue`, `notification_templates`, `sla_configurations`, `holidays`, `app_settings`, `counters` (numeración atómica `NC-AAAA-NNNNNN`), `integration_settings`, `access_logs`, `password_resets`, `audit_logs`.

Restricciones destacadas:

* `credit_notes (company_id, doc_type, letter, point_of_sale, number)` único: evita la doble emisión.
* `source_documents (company_id, doc_type, letter, point_of_sale, number)` único: elimina referencias ambiguas entre sociedades.
* `approvals (task_id)` único: una sola decisión por etapa ejecutada.
* Disparadores en PostgreSQL: `audit_logs` y `ticket_history` son de solo inserción; en `approvals` solo puede marcarse la invalidación, nunca cambiar la decisión, el aprobador ni la fecha.

## Seguridad

* Permisos verificados **en el servidor** en cada acción (`run(…, ["permiso"])`, `authorizeTask`) y en cada consulta de tickets (`ticketVisibility`). El menú solo es una ayuda visual.
* Visibilidad de solicitudes: propias, observadas, asignadas (directo, por rol o por delegación), de clientes asignados (`ticket.view.customers`), del sector (`ticket.view.department`) o todas (`ticket.view.all`).
* Bloqueo de usuario tras 5 intentos fallidos (15 minutos), límite por IP, registro de accesos y mensaje genérico ante credenciales incorrectas.
* Adjuntos privados servidos solo por `/api/attachments/[id]` tras validar el permiso sobre el ticket. Se restringen las extensiones y el tamaño (15 MB por defecto).
* Validación con Zod en el servidor, consultas parametrizadas (Drizzle), protección CSRF propia de las acciones de servidor de Next.js y cabeceras de seguridad (HSTS, `X-Frame-Options`, `nosniff`).
* No existe registro público. Las altas las hace un administrador con una contraseña temporal de cambio obligatorio.
* Separación de ambientes por variables de entorno (`APP_ENV`). Los usuarios de demo se rechazan en producción.
