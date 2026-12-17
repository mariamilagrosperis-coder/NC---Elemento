import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, closeDb } from "../src/server/db";

async function main() {
  if (process.env.APP_ENV === "production") throw new Error("db:reset está bloqueado en producción");
  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; DROP SCHEMA IF EXISTS drizzle CASCADE;`);
  console.log("✔ Base reiniciada");
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
