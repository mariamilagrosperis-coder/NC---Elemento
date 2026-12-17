# Manual de usuario

## Ingreso
Ingrese con su usuario y contraseña. Si la olvidó, use «¿Olvidó su contraseña?» y recibirá un enlace en su correo corporativo. La aplicación puede instalarse en el celular o la PC desde el navegador (opción «Instalar aplicación» o «Agregar a pantalla de inicio»).

## Inicio
Muestra sus acciones pendientes, aprobaciones, consultas por responder, tareas vencidas, sus solicitudes abiertas y completadas, las últimas notificaciones y la actividad reciente. El **semáforo** indica: verde, dentro del plazo; amarillo, próximo a vencer; rojo, fuera de término; gris, finalizado o cancelado.

## Crear una solicitud (Nueva solicitud)
1. **Cliente y comprobante:** busque el cliente por código, razón social o CUIT. Elija la sociedad (STS o RIAG) y, si el comprobante está cargado, selecciónelo: se completan el número, la fecha y los artículos disponibles. El número también puede escribirse a mano (`2-58745` o `A-0002-00058745`).
2. **Motivo:** al elegirlo se muestra para qué sirve y la condición para emitir la NC. *Una solicitud = un motivo.* Si el reclamo tiene varios motivos, cree solicitudes separadas.
3. **Descripción** (obligatoria), **retiro de mercadería**, **alcance** (total o parcial), prioridad e importe estimado.
4. **Artículos:** obligatorios si la NC es parcial. Los campos cambian según el motivo (cantidades, precios, descuentos, lote, etc.).
5. **Adjuntos:** facturas, remitos, fotos, correos, Excel o PDF (hasta 15 MB cada uno).
6. **Guardar borrador** o **Enviar solicitud**. Al enviar se asigna el número (`NC-2026-000001`) y el circuito arranca automáticamente.

El sistema advierte si existe una solicitud similar (mismo cliente, comprobante y motivo) y pide confirmación.

## Seguir una solicitud
En el detalle se ve el progreso del circuito, la etapa actual, el responsable, la antigüedad y el vencimiento; también la información general, los artículos, la logística, la conversación (con menciones `@usuario`), la línea de tiempo, los participantes, la documentación y los documentos asociados (NC emitidas y caso de Calidad).

* **Si le piden información:** aparece un recuadro amarillo. Responda, adjunte lo necesario y, si corresponde, corrija datos. Si modifica datos relevantes (importe, comprobante o retiro), las aprobaciones ya dadas deberán repetirse.
* **Si la rechazan:** el rechazo es definitivo y usted debe **cancelarla** desde el mismo detalle.

## Aprobar o validar (Aprobaciones)
Abra la solicitud y use **Aprobar**, **Rechazar** (con justificación obligatoria) o **Solicitar información** para pedir correcciones. Las aprobaciones obligatorias no pueden omitirse. Si tiene una delegación activa, verá también las tareas del titular.

## Logística y devoluciones
En las solicitudes asignadas complete dirección, contacto, fecha programada, transporte, estado del retiro, cantidades retiradas e incidencias. **Guardar seguimiento** registra avances; **Guardar y completar etapa** pasa a la siguiente cuando el retiro está realizado o en tránsito (o si no requiere retiro).

## Recepción de mercadería (Depósito / Fábrica)
Indique si hubo movimiento físico, el almacén de ingreso (se sugiere el de referencia del motivo), las cantidades recibidas por artículo y las observaciones, y adjunte evidencia. Si recibe menos de lo esperado, la recepción es **parcial**: se genera una revisión comercial y no se habilita automáticamente la NC total.

## Facturación
La bandeja separa las solicitudes en: habilitadas para emitir, con inconsistencias, bloqueadas por aprobaciones, bloqueadas por logística, pendientes de refacturación y emitidas. Emita la NC en SAP y regístrela: sociedad, tipo, letra, punto de venta, número, fecha, importe, moneda, referencia, ID de SAP y PDF. Si corresponden varias NC (por ejemplo, de distintas sociedades), indique «No es la última» hasta registrar la final. El sistema impide registrar dos veces el mismo número. En los rechazos de FCE, registre luego la refacturación.

## Cuentas Corrientes
Consulta de las NC emitidas (Facturación → Emitidas) y notificaciones como observador de las solicitudes de sus clientes.

## Control de Calidad
Al emitirse una NC por **media fallada** se abre automáticamente un caso vinculado. En él se registran el tipo de falla, el sector de análisis, la causa raíz, el resultado, las acciones correctivas y preventivas (con responsable y fecha) y la verificación de efectividad. El caso se cierra en forma independiente de la NC.

## Reportes y dashboard
**Reportes** incluye la vista para la reunión semanal (abiertas, antigüedad, vencimientos y próximo paso) y un listado general con exportación a Excel y CSV. **Dashboard gerencial** muestra los indicadores; un clic en una barra abre el detalle de las solicitudes.

## Notificaciones
Campana superior y módulo Notificaciones: filtrar no leídas, marcar como leída o marcar todas. Cada aviso tiene un enlace directo a la solicitud y también se envía por correo.
