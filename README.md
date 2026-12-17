# ELEMENTO | Gestión de Notas de Crédito

Plataforma propia para gestionar el circuito completo de solicitudes de notas de crédito y devoluciones de Elemento Medias, pensada para reemplazar progresivamente a InvGate en este proceso.

Incluye autenticación propia, permisos por rol, un motor de circuitos configurable y versionado, aprobaciones, solicitudes de información, logística, recepción de mercadería, facturación (registro manual de la NC emitida en SAP), Control de Calidad, SLA en días hábiles, notificaciones internas y por correo, dashboard gerencial, reportes exportables, auditoría inmutable, importaciones, migración de históricos de InvGate y una capa de integración desacoplada con SAP Business One (Service Layer).

> **Estado:** primera versión funcional (Fases 1 y 2 completas; Fases 3 y 4 de SAP preparadas, con escritura bloqueada). Antes de pasar a producción, revise **[docs/SUPUESTOS_Y_PENDIENTES.md](docs/SUPUESTOS_Y_PENDIENTES.md)**.

## Inicio rápido (desarrollo)

Requisitos: Node.js 20 o superior y PostgreSQL 14 o superior (local, Docker o Neon).

```bash
cp .env.example .env          # completar DATABASE_URL y CRON_SECRET
npm install
npm run db:migrate            # crea las tablas
npm run db:seed               # configuración base + datos ficticios (si SEED_DEMO_DATA=true)
npm run dev                   # http://localhost:3000
```

Usuarios de demostración (todos ficticios; contraseña `Elemento2026`):
`admin`, `pmo`, `solicitante`, `vendedor1`, `vendedor2`, `analista`, `gcomercial`, `gadmin`, `gproduccion`, `logistica`, `logistica2`, `deposito`, `facturacion`, `ctacte`, `calidad`.

Los usuarios de demostración quedan **rechazados en producción** (`APP_ENV=production`) aunque existan en la base, y el seed no los crea en ese ambiente.

## Comandos

| Comando | Para qué |
|---|---|
| `npm run dev` / `build` / `start` | Desarrollo, compilación y ejecución |
| `npm run db:migrate` | Aplica migraciones (`drizzle/`) |
| `npm run db:seed` | Carga configuración base (idempotente) y, opcionalmente, datos de demo |
| `npm run db:reset` | Reinicia la base (bloqueado en producción) |
| `npm run db:generate` | Genera una nueva migración luego de modificar `src/server/db/schema.ts` |
| `npm test` | 41 pruebas automatizadas sobre PostgreSQL real (base `elemento_nc_test` o `TEST_DATABASE_URL`) |
| `npm run worker` | Scheduler para servidor propio (en Vercel se usa Vercel Cron) |
| `npx tsx scripts/smoke.ts` | Recorre todas las pantallas con distintos perfiles contra una instancia en el puerto 3100 |

## Documentación

| Documento | Contenido |
|---|---|
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Arquitectura, diagramas, modelo de datos (ER), motor de workflows, seguridad |
| [docs/INSTALACION.md](docs/INSTALACION.md) | Instalación local, PostgreSQL, despliegue en Vercel + Neon, Docker / infraestructura propia |
| [docs/MANUAL_ADMINISTRADOR.md](docs/MANUAL_ADMINISTRADOR.md) | Usuarios, roles, motivos, responsables, circuitos, SLA, calendario, plantillas, importaciones |
| [docs/MANUAL_USUARIO.md](docs/MANUAL_USUARIO.md) | Uso diario por perfil: solicitantes, aprobadores, logística, depósito, facturación, calidad |
| [docs/INTEGRACION_SAP.md](docs/INTEGRACION_SAP.md) | Estrategia por fases con SAP Business One HANA |
| [docs/PRUEBAS.md](docs/PRUEBAS.md) | Criterios de aceptación y cómo se verifican |
| [docs/SUPUESTOS_Y_PENDIENTES.md](docs/SUPUESTOS_Y_PENDIENTES.md) | Reglas a validar con el negocio antes de producción |

## Estructura

```
src/
  app/                 Pantallas (Next.js App Router), acciones de servidor y API
    (app)/             Módulos protegidos por sesión (menú principal)
    actions/           Acciones de servidor (siempre validan sesión y permisos)
    api/               Descarga de adjuntos, exportación, scheduler
  components/          Componentes de interfaz
  lib/                 Formatos AR, comprobantes, horas hábiles, menú
  server/
    db/                Esquema PostgreSQL (Drizzle ORM)
    auth/              Sesiones, contraseñas, permisos y visibilidad
    workflow/          Motor de circuitos (definición, evaluación, ejecución)
    services/          Reglas de negocio: solicitudes, operaciones, SLA, consultas, importaciones
    notifications/     Notificaciones internas, cola de correo, Microsoft Graph
    integrations/sap/  Interfaz ERP + proveedor de simulación + Service Layer
    storage/           Adjuntos privados (disco local o S3 compatible)
    seed/              Configuración inicial (13 motivos, circuitos, roles) y datos de demo
drizzle/               Migraciones SQL
tests/                 Pruebas automatizadas (Vitest)
```

## Identidad visual

El rojo corporativo está definido en `tailwind.config.ts` (`brand`) con un valor de referencia, y `public/logo.svg` es un **marcador provisorio**. Reemplace ambos por los valores y el logo oficiales de Elemento (mismo nombre de archivo).
