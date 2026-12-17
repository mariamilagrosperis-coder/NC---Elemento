# Integración con SAP Business One (HANA)

## Principios
* La aplicación **funciona sin SAP**. Toda la integración pasa por la interfaz `ErpProvider` (`src/server/integrations/sap/types.ts`) y se cambia de proveedor con `SAP_PROVIDER`:
  * `mock`: proveedor local de prueba que lee los comprobantes cargados o importados en la base.
  * `servicelayer`: SAP Business One Service Layer (OData, `/b1s/v2`).
* **Nunca** se escribe directamente en tablas de SAP ni se expone HANA a internet. Si Service Layer no es accesible desde Vercel, se instala un servicio intermedio dentro de la red corporativa (o se despliega la aplicación en infraestructura propia).
* Las credenciales viven solo en variables de entorno del backend, con un **usuario de integración de permisos mínimos** por sociedad (`SAP_STS_*`, `SAP_RIAG_*`).
* Cada operación se registra como trabajo (`integration_jobs`), con clave de idempotencia única, intentos, resultado, error y logs (`integration_logs`). Las operaciones exitosas no se repiten.
* Se usan ambientes de prueba de SAP distintos de producción.

## Fase 1 — Funcionamiento independiente (implementada)
Maestros locales (clientes, artículos, almacenes, asignaciones) e importación de comprobantes desde CSV o Excel con vista previa. Las NC se emiten en SAP manualmente y se registran en la aplicación (número, sociedad, PV, letra, importe, `DocEntry`, PDF).

## Fase 2/3 — Consulta (preparada)
`ServiceLayerProvider` implementa login por sociedad con renovación de sesión, reintentos ante errores 5xx o 401, tiempos de espera y:

| Operación | Entidad Service Layer | Referencia de tabla |
|---|---|---|
| Buscar socios de negocio | `BusinessPartners` | OCRD / CRD1 |
| Facturas de un cliente | `Invoices?$filter=CardCode eq …` | OINV / INV1 |
| Detalle de factura | `Invoices(DocEntry)` | OINV / INV1 |
| NC vinculadas a la factura | `CreditNotes` con `BaseType 13` y `BaseEntry` | ORIN / RIN1 |

Pendiente de implementar al conectar: sincronización programada de `Items` (OITM), `SalesPersons` (OSLP), `Warehouses` (OWHS), stock (OITW), lotes (OBTN), entregas (ODLN) y devoluciones (ORDN), con conciliación de diferencias. La pantalla **Integración SAP** permite probar la conexión y consultar facturas por sociedad.

**Validar con el equipo SAP de Elemento:** el mapeo exacto de punto de venta, letra y número fiscal (campos `PointOfIssueCode`, `FolioPrefixString` y `FolioNumber`, o campos de usuario de la localización argentina), la versión de Service Layer y la URL accesible.

## Fase 4 — Transaccional (bloqueada)
`createCreditNoteDraft` lanza un error mientras `SAP_ALLOW_WRITE` no sea `true`. Diseño previsto:
1. Crear un **borrador** (`Drafts` con `DocObjectCode = oCreditNotes`) vinculado a la factura base (`BaseType 13`, `BaseEntry`, `BaseLine`). Nunca un documento definitivo.
2. Para devoluciones con mercadería: documento de devolución (`Returns`, ORDN) vinculado a la entrega, considerando lotes y costo FIFO.
3. Consultar el estado, recuperar el número definitivo e información fiscal (CAE), sincronizar el ticket y conciliar.
4. Idempotencia por `ticketId + operación + sociedad` y detección de documentos duplicados.

No todos los motivos implican movimiento de mercadería: el impacto contable y de inventario por motivo debe definirlo Elemento antes de habilitar esta fase.
