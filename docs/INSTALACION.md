# Instalación y despliegue

## 1. Variables de entorno

Copie `.env.example` a `.env` (o cárguelas en el panel de Vercel). **Nunca** suba `.env` al repositorio.

| Variable | Obligatoria | Descripción |
|---|---|---|
| `DATABASE_URL` | Sí | Cadena de conexión PostgreSQL. En Neon incluya `?sslmode=require` |
| `APP_URL` | Sí | URL pública (se usa en enlaces de correos) |
| `APP_ENV` | Sí | `development`, `test` o `production` |
| `CRON_SECRET` | Sí | Secreto del scheduler (`openssl rand -hex 32`) |
| `SEED_DEMO_DATA` | No | `true` carga datos ficticios (ignorado en producción) |
| `STORAGE_DRIVER` | Sí | `local` o `s3`. **En Vercel debe ser `s3`** |
| `S3_*` | Si `s3` | Endpoint, región, bucket y credenciales (R2, S3, MinIO) |
| `MAIL_PROVIDER` | Sí | `log` (consola) o `graph` (Microsoft 365) |
| `GRAPH_*`, `MAIL_FROM` | Si `graph` | Registro de aplicación en Entra ID con permiso `Mail.Send` |
| `SAP_PROVIDER` | Sí | `mock` (simulación) o `servicelayer` |
| `SAP_STS_*`, `SAP_RIAG_*` | Si `servicelayer` | URL, CompanyDB, usuario y clave de integración por sociedad |
| `SAP_ALLOW_WRITE` | No | Debe quedar en `false` hasta la Fase 4 autorizada |

## 2. PostgreSQL

**Local:** `createdb elemento_nc` (y `elemento_nc_test` para las pruebas).

**Neon (recomendado para Vercel):**
1. Cree un proyecto en neon.tech (el plan gratuito alcanza para empezar; verifique límites antes de producción).
2. Copie la cadena de conexión *pooled* y úsela como `DATABASE_URL`.
3. Cree una rama separada para pruebas y otra para producción.

Luego ejecute:

```bash
npm install
npm run db:migrate
npm run db:seed
```

`db:seed` es idempotente: puede volver a ejecutarse para completar la configuración base sin duplicar datos.

## 3. Despliegue en Vercel

1. Suba el proyecto a un repositorio GitHub privado.
2. En Vercel: *Add New → Project*, importe el repositorio (framework: Next.js).
3. Cargue las variables de entorno del punto 1 en *Production* y *Preview* (con bases distintas).
4. Configure *Build Command*: `npm run db:migrate && npm run build`, así las migraciones se aplican en cada despliegue.
5. Configure el almacenamiento S3 compatible para los adjuntos (`STORAGE_DRIVER=s3`).
6. **Scheduler:** `vercel.json` define una ejecución diaria de `/api/cron/tick`, el máximo que permite el plan gratuito. En un plan pago, cambie a `*/15 * * * *`. También puede invocar el endpoint desde un programador externo con la cabecera `Authorization: Bearer <CRON_SECRET>`.
7. Cree el primer administrador real (ver abajo) y verifique `APP_ENV=production`.

### Primer administrador en producción

Con `APP_ENV=production`, el seed **no** crea usuarios. Para crear el primero, use la consola SQL de Neon o ejecute localmente con la `DATABASE_URL` de producción:

```bash
npx tsx -e "
import 'dotenv/config';
import { db } from './src/server/db';
import * as s from './src/server/db/schema';
import { hashPassword } from './src/server/auth/core';
import { eq } from 'drizzle-orm';
(async () => {
  const [u] = await db.insert(s.users).values({ username: 'admin.sistemas', email: 'sistemas@elemento.com.ar', firstName: 'Admin', lastName: 'Sistemas', passwordHash: await hashPassword('CAMBIAR-esta-clave-1'), mustChangePassword: true }).returning();
  const [r] = await db.select().from(s.roles).where(eq(s.roles.code, 'ADMIN'));
  await db.insert(s.userRoles).values({ userId: u.id, roleId: r.id });
  process.exit(0);
})();"
```

## 4. Infraestructura propia (Docker)

```bash
cp .env.example .env    # APP_ENV=production, STORAGE_DRIVER=local, MAIL_PROVIDER=graph…
docker compose up -d --build
docker compose exec app npm run db:seed
```

Esto levanta PostgreSQL 16, la aplicación (que aplica las migraciones al iniciar) y el `worker` del scheduler, que corre cada minuto. Los adjuntos se guardan en el volumen `storage`. Ubique la aplicación detrás de un proxy HTTPS (IIS, Nginx o el que use Elemento) y programe **backups** diarios de PostgreSQL (`pg_dump`) y del volumen de adjuntos.

## 5. Backups y recuperación

* Neon ofrece restauración a un punto en el tiempo. Defina la retención según la política de Elemento.
* En infraestructura propia: `pg_dump -Fc` diario con rotación, y copia del almacenamiento de adjuntos.
* Pruebe la restauración en el ambiente de prueba al menos una vez por trimestre.

## 6. Pruebas

```bash
createdb elemento_nc_test       # o defina TEST_DATABASE_URL
npm test
```

Las pruebas recrean el esquema de la base de pruebas: **nunca** apunte `TEST_DATABASE_URL` a producción.
