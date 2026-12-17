/** Seed automático en cada despliegue: configuración base idempotente y datos de demo solo si la base está vacía. */
import "dotenv/config";
if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
import { count } from "drizzle-orm";
import { db, closeDb } from "../src/server/db";
import { tickets } from "../src/server/db/schema";
import { seedConfig, seedDemoMasters } from "../src/server/seed";
import { seedDemoTickets } from "../src/server/seed/demo-tickets";

async function main() {
  await db.transaction(async (tx) => { await seedConfig(tx); });
  const [{ n }] = await db.select({ n: count() }).from(tickets);
  if (process.env.SEED_DEMO_DATA === "true" && process.env.APP_ENV !== "production" && Number(n) === 0) {
    await db.transaction(async (tx) => { const ids = await seedDemoMasters(tx); await seedDemoTickets(tx, ids); });
    console.log("✔ Datos de demostración cargados");
  } else console.log("✔ Configuración base verificada (sin datos de demo nuevos)");
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
