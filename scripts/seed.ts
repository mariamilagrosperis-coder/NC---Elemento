import "dotenv/config";
import { db, closeDb } from "../src/server/db";
import { seedConfig, seedDemoMasters } from "../src/server/seed";
import { seedDemoTickets } from "../src/server/seed/demo-tickets";

async function main() {
  await db.transaction(async (tx) => { await seedConfig(tx); });
  console.log("✔ Configuración base (roles, permisos, motivos, circuitos, plantillas, feriados, SLA)");
  if (process.env.SEED_DEMO_DATA === "true" && process.env.APP_ENV !== "production") {
    await db.transaction(async (tx) => {
      const ids = await seedDemoMasters(tx);
      await seedDemoTickets(tx, ids);
    });
    console.log("✔ Datos de demostración ficticios. Usuarios: admin, pmo, solicitante, vendedor1, analista, gcomercial, gadmin, gproduccion, logistica, deposito, facturacion, ctacte, calidad — contraseña: Elemento2026");
  }
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
