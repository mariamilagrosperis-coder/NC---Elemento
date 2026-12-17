/** Worker para infraestructura propia: ejecuta el scheduler cada minuto (en Vercel se usa vercel.json → /api/cron/tick). */
import "dotenv/config";
import { runTick } from "../src/server/services/scheduler";
async function loop() {
  try { console.log(new Date().toISOString(), await runTick()); } catch (e) { console.error(e); }
  setTimeout(loop, 60_000);
}
loop();
