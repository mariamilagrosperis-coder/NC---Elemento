# Manual del administrador y de configuración

Todo lo operativo se configura desde **Administración**, sin desarrollo. Cada cambio queda registrado en **Auditoría** con usuario, fecha, valor anterior y valor nuevo.

## Usuarios (Administración → Usuarios)
* **Alta:** usuario, correo corporativo, nombre, apellido, sector, cargo, superior (se usa para escalamientos) y uno o varios roles. El sistema genera una contraseña temporal, la muestra una vez, la envía por correo y obliga a cambiarla.
* **Dar de baja / reactivar:** la baja cierra las sesiones abiertas. No se eliminan usuarios para no perder trazabilidad.
* **Bloquear / desbloquear:** el bloqueo es manual. Además existe un bloqueo automático de 15 minutos tras 5 intentos fallidos.
* **Restablecer clave:** genera una nueva contraseña temporal.
* Los usuarios también pueden recuperar su contraseña con «¿Olvidó su contraseña?», que envía un enlace válido por 1 hora.

## Roles y permisos (Administración → Roles y permisos)
Matriz de permisos por rol. Se pueden crear roles nuevos (por ejemplo COMPRAS). Los permisos se validan siempre en el servidor y el menú muestra solo los módulos habilitados.

Permisos de visibilidad de solicitudes: `ticket.view.own` (propias y en las que participa), `ticket.view.customers` (clientes asignados), `ticket.view.department` (su sector) y `ticket.view.all` (todas).

## Motivos de NC (Administración → Motivos)
Por cada motivo se configura: nombre, descripción, ayuda «cuándo usarlo» (se muestra al usuario), circuito asociado, regla de retiro (`PERMITIDO`, `REQUERIDO`, `NO_PERMITIDO` o `EVALUAR`), si requiere comprobante, si exige artículos cuando la NC es parcial, campos obligatorios (`estimatedAmount`, `docDate`, `items`), campos visibles de ítems, almacén de referencia, condición para facturar, observadores automáticos (`VENDEDOR`, `ANALISTA`, `CTA_CTE`) y habilitación.

Si se elige «Retiro = Sí» en un motivo `NO_PERMITIDO`, el usuario ve: *«El motivo elegido no corresponde al tipo de movimiento indicado. Por favor, corrija la selección.»* y no puede avanzar.

Un motivo no puede habilitarse si su circuito no tiene una versión publicada. **NC MARKETING** queda deshabilitado hasta confirmar el aprobador.

## Responsables y aprobadores (Administración → Responsables)
Cada etapa del circuito apunta a un responsable configurable:

| Clave | Uso inicial | Referencia TO BE |
|---|---|---|
| `GER_COMERCIAL` | Aprobación de devolución, media fallada, error de pedido, acuerdos y promociones | HV |
| `GER_ADMINISTRACION` | Anulación de anticipo, error de administración, pronto pago, rechazo de FCE | GL |
| `GER_PRODUCCION` | Gerencia de Producción | FS |
| `LOGISTICA_VALIDACION` | Validación de faltantes, coordinación de retiros y traslados | «Ari» |
| `APROBACION_INTERMEDIA` | Aprobación de faltantes y validación intermedia de fallas | «Fran» |
| `DEPOSITO_RECEPCION` | Ingreso de mercadería | — |
| `FACTURACION` | Emisión de NC y refacturación | — |
| `REVISION_COMERCIAL` | Revisión de recepciones parciales | — |
| `APROBADOR_MARKETING` | Pendiente de definir | — |

Si se asigna un **usuario**, la tarea es suya (o de su delegado). Si solo hay un **rol**, cualquier integrante del rol puede tomarla. Los cambios aplican a las etapas que se inicien desde ese momento.

## Circuitos (Configuración de circuitos)
1. Abra el circuito y presione **Crear borrador para editar**. Las versiones publicadas no se modifican.
2. En el lienzo: **+ Agregar nodo**, arrastre los nodos y conéctelos arrastrando desde el borde de un nodo hacia otro. Haga clic en un nodo para configurar nombre, tipo, responsable, estado operativo, plazo y ayuda. Haga clic en una conexión para definir el resultado que la dispara y una condición opcional.
3. El panel **Validación** muestra los errores (etapas sin responsable, sin salida, inalcanzables, etc.).
4. Use **Simulación** para ver el recorrido con o sin retiro, con logística, con recepción parcial o con un rechazo.
5. **Guardar borrador** y luego **Publicar versión**. Las solicitudes en curso conservan la versión anterior.
6. **Duplicar circuito** crea un circuito nuevo, que luego puede asociarse a un motivo.

El botón **Ver JSON** permite editar la definición en forma avanzada.

## SLA (Administración → SLA)
Horas hábiles por tipo de etapa, clave de etapa, motivo, prioridad o área (se aplica la regla más específica). `TOTAL` define el plazo total de resolución. El «% aviso» marca el semáforo amarillo y el recordatorio. Si «Escalar» está activo, al vencer se notifica al superior del responsable. **Los valores cargados son de referencia y requieren validación del negocio.**

## Calendario laboral
Jornada (por defecto de 9 a 18 h) y feriados. Se cargaron los feriados nacionales de 2026 como referencia: verifíquelos y agregue los de los años siguientes.

## Plantillas de notificación
Asunto y texto por evento, con canal interno y canal de correo activables. Variables disponibles: `{{number}}`, `{{stage}}`, `{{customer}}`, `{{reason}}`, `{{comment}}` y `{{actor}}`. La cola de correo (Auditoría → Cola de correo) muestra envíos, reintentos y errores.

## Delegaciones
El administrador o cada usuario (desde **Mi perfil**) registra el titular, el delegado y el período. El delegado ve las tareas en su bandeja y la aprobación queda registrada «por delegación de…».

## Importaciones y migración
Clientes, artículos, almacenes, asignación de vendedores, analistas y cuentas corrientes, comprobantes (una fila por línea) e histórico de InvGate. Siempre se hace: **1. vista previa y validación → 2. confirmar**. Se puede descargar una plantilla CSV por tipo. Los tickets de InvGate se importan como **Históricos** y no disparan aprobaciones, notificaciones, movimientos ni emisiones.

## Reasignación de tareas
Con el permiso `task.reassign` (PMO o Administrador), desde el detalle de la solicitud: elegir el usuario e indicar el motivo, que queda auditado.

## Scheduler
`/api/cron/tick` (o `npm run worker`) envía los correos pendientes, los recordatorios de próximas a vencer, los avisos de vencidas con escalamiento y marca las acciones correctivas vencidas.
