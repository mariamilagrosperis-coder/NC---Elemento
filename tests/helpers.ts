import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, type Tx } from "@/server/db";
import { seedConfig, seedDemoMasters } from "@/server/seed";
import { driver } from "@/server/seed/driver";

let ready: Promise<void> | null = null;
export function prepareDb() {
  ready ??= (async () => {
    await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;`);
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db.transaction(async (tx) => { await seedConfig(tx); await seedDemoMasters(tx); });
  })();
  return ready;
}

class Rollback extends Error {}
/** Ejecuta la prueba dentro de una transacción que se revierte al final (aislamiento total). */
export async function inTx(fn: (tx: Tx, d: ReturnType<typeof driver>) => Promise<void>) {
  try {
    await db.transaction(async (tx) => { await fn(tx, driver(tx)); throw new Rollback(); });
  } catch (e) { if (!(e instanceof Rollback)) throw e; }
}
