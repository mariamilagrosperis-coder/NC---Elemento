import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;
/** Transacción o conexión: todas las funciones de dominio aceptan cualquiera de las dos. */
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0] | DB;

const g = globalThis as unknown as { __pool?: Pool; __db?: DB };

export function getPool(): Pool {
  if (!g.__pool) {
    const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
    if (!url) throw new Error("DATABASE_URL no está configurada");
    g.__pool = new Pool({
      connectionString: url,
      max: Number(process.env.DB_POOL_MAX ?? 5),
      ssl: /sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
  }
  return g.__pool;
}

export const db: DB = new Proxy({} as DB, {
  get(_t, prop) {
    if (!g.__db) g.__db = drizzle(getPool(), { schema });
    return (g.__db as any)[prop];
  },
});

export async function closeDb() {
  await g.__pool?.end();
  g.__pool = undefined;
  g.__db = undefined;
}

export { schema };
