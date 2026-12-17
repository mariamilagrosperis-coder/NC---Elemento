# Supuestos y puntos a validar antes de producción

La presentación «Circuito Notas de Crédito (TO BE)» **no se recibió**: la configuración inicial se construyó con la matriz y las reglas del documento de requerimientos. Todo lo que figura abajo es parametrizable desde la aplicación; nada requiere cambiar código.

## Reglas de negocio
| # | Tema | Supuesto aplicado | Validar con |
|---|---|---|---|
| 1 | **NC MARKETING** | Motivo deshabilitado y circuito en borrador: la documentación indica «Gerencia Administración (HV)», inconsistente | Dirección / Administración |
| 2 | Roles de «Ari» y «Fran» | Ari = Logística (validación y coordinación). Fran = «aprobación intermedia», vinculada inicialmente a Gerencia de Producción | Logística / Producción |
| 3 | Faltante / faltante de stock | Validación de Logística → aprobación intermedia → (si hay movimiento físico: recepción) → facturación. Aprobación final FS no agregada como etapa separada | Producción |
| 4 | Media fallada «Ari → Fran → Ari» | Logística coordina el retiro → validación intermedia de la falla → Logística traslada a fábrica | Logística |
| 5 | Rechazo cliente | Sin aprobación; se factura al confirmarse el ingreso a fábrica (almacén 01 sugerido) | Comercial / Depósito |
| 6 | Compatibilidad motivo ↔ retiro | Administrativos y comerciales: retiro NO permitido; faltantes y error de pedido: «evaluar caso a caso» | Comercial |
| 7 | Rechazo | Rechazo = definitivo (el solicitante cancela). Las correcciones se piden con «Solicitar información» | PMO |
| 8 | Datos «relevantes» que invalidan aprobaciones | Importe, alcance, retiro, comprobante, sociedad, necesidad logística y artículos | Gerencias |
| 9 | Recepción parcial | Genera una revisión del Analista Comercial antes de facturar | Comercial |
| 10 | Almacenes de referencia | 01, 02 y 03 creados como referencia; las solicitudes los sugieren pero no los fijan | Depósito |
| 11 | Detección de duplicados | Mismo cliente + sociedad + comprobante + motivo no cancelado; sin comprobante: mismo importe en 30 días | PMO |
| 12 | Observadores automáticos | Vendedor, analista y cuentas corrientes del cliente | Comercial |

## SLA y calendario
Los plazos cargados (aprobaciones 16 h hábiles, urgentes 4 h, logística 24 h, recepción 40 h, facturación 16 h, total 80 h) son **ejemplos**. La jornada es de 9 a 18 h y los feriados de 2026 son de referencia.

## Datos e integración
* Razón social y CUIT de **STS** y **RIAG** se dejaron «a completar».
* Mapeo fiscal en SAP (punto de venta, letra y número) y versión de Service Layer: ver [INTEGRACION_SAP.md](INTEGRACION_SAP.md).
* Migración InvGate: requiere una exportación autorizada (CSV/Excel). No se intentó acceder a InvGate.
* Correo: requiere un registro de aplicación en Entra ID con permiso `Mail.Send` aprobado por TI, y una casilla remitente.
* Inicio de sesión con Microsoft 365 / Entra ID: preparado (`users.external_id`), no implementado. Se recomienda Auth.js o MSAL con OIDC.

## Identidad visual
`public/logo.svg` es un marcador provisorio y el rojo `#C1121F` es un valor de referencia: reemplácelos por los oficiales.

## Límites conocidos de esta versión
* Las etapas paralelas (dos aprobaciones simultáneas) no están implementadas: los circuitos son secuenciales con bifurcaciones condicionales.
* El inicio de sesión con Entra ID y la sincronización automática con SAP quedan para fases siguientes.
* En Vercel, los adjuntos requieren almacenamiento S3 compatible (el disco es efímero).
* El limitador de intentos por IP es en memoria (por instancia); el bloqueo por usuario sí es persistente.
