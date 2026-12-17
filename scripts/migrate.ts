import "dotenv/config";
// Las migraciones usan la conexión directa (sin pooler) cuando está disponible (Neon / Vercel).
if (process.env.DATABASE_URL_UNPOOLED) process.env.DATABASE_URL = process.env.DATABASE_URL_UNPOOLED;
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, closeDb } from "../src/server/db";

async function main() {
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("✔ Migraciones aplicadas");
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
