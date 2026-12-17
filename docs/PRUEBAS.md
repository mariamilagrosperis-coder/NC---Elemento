# Pruebas y criterios de aceptación

## Automatizadas
`npm test` ejecuta 41 pruebas sobre PostgreSQL real; cada una corre en una transacción que se revierte al terminar. Además, `scripts/smoke.ts` recorre todas las pantallas (incluido el detalle de cada solicitud, circuito y caso; 65 URL con los datos de demo) con cuatro perfiles distintos contra una instancia en ejecución y falla ante cualquier error de servidor.

| # | Criterio | Cómo se verifica |
|---|---|---|
| 1 | Inicio de sesión con distintos usuarios | `scripts/smoke.ts` (admin, solicitante, facturacion, deposito) y prueba manual de la pantalla de ingreso |
| 2 | Restricción de acceso según roles | Smoke test (redirección a «Sin permisos») · prueba «un usuario sin el rol no puede aprobar» |
| 3 | Creación de tickets | Driver de pruebas y seed de demo (14 solicitudes creadas por el motor) |
| 4 | Derivación de los 13 motivos | «Derivación automática de los 13 motivos» (12 activos + Marketing bloqueado) |
| 5 | Aprobación y rechazo | «el rechazo exige justificación…», circuitos completos |
| 6 | Solicitud de información y retorno | «el ticket queda pendiente, vuelve a la etapa…» (ciclo repetido dos veces) |
| 7 | Corrección de datos | «modificar datos relevantes luego de aprobar invalida y repite la aprobación» |
| 8 | Gestión de retiros | Circuitos de devolución y media fallada (`updateLogistics` / `completeLogistics`) |
| 9 | Recepción total y parcial | «la recepción parcial genera revisión…» |
| 10 | Bloqueo de facturación | «bloquea la emisión sin aprobaciones o sin recepción requerida» |
| 11 | Emisión manual registrada | Circuitos completos, varias NC por solicitud |
| 12 | Prevención de duplicados | Solicitudes duplicadas · NC con el mismo número · doble aprobación |
| 13 | Seguimiento de refacturación | «Rechazo de FCE: NC emitida → refacturación → cierre» |
| 14 | Notificaciones | Menciones (prueba) · cola de correo en Auditoría |
| 15 | Observadores | «observadores automáticos» |
| 16 | Menciones | «menciones notifican al usuario mencionado» |
| 17 | Vencimientos | «SLA en horas hábiles: salta fines de semana y feriados» · demo con tareas vencidas |
| 18 | Exportación | `/api/export?format=csv` incluido en el smoke test |
| 19 | Indicadores | Dashboard verificado con datos de demo (importes sin duplicar: suma de NC distintas) |
| 20 | Casos de Calidad automáticos | «Media fallada genera automáticamente el caso de Calidad» |
| 21 | Versionado de workflows | «una nueva versión publicada no altera tickets en curso» · «no permite publicar circuitos inválidos» |
| 22 | Persistencia tras reinicio | PostgreSQL; el smoke test corre sobre una instancia reiniciada |
| 23 | Simulación de integración SAP | Proveedor `mock` + pantalla Integración SAP (prueba de conexión y consulta de facturas) |
| 24 | Protección entre usuarios | «un usuario sin permisos no ve solicitudes ajenas» · descarga de adjuntos con validación |

Otras garantías probadas: aprobaciones inmutables e historial inmutable (disparadores de base), delegación registrada «por delegación de», reasignación auditada y prohibición de cancelar con NC emitida.

## Recorrido manual sugerido (ambiente de demo)
1. `solicitante` → Nueva solicitud → cliente «Distribuidora Del Sur», comprobante, motivo **01 Devolución**, Retiro = Sí, un artículo → Enviar.
2. Cambiar a **09 Acuerdos comerciales** con Retiro = Sí → verificar el mensaje de incompatibilidad.
3. `gcomercial` → Aprobaciones → Solicitar información → `solicitante` responde corrigiendo el importe → se pide aprobar de nuevo.
4. `gcomercial` aprueba → `logistica` coordina y completa → `deposito` recibe parcial → `analista` completa la revisión → `facturacion` registra la NC.
5. `pmo` → Dashboard, Reportes (reunión semanal), Calendario de vencimientos, Auditoría.
6. `admin` → Configuración de circuitos → crear borrador, mover un nodo, simular, publicar; comprobar que la solicitud anterior conserva su versión.
