import { runTick } from "@/server/services/scheduler";

/** Scheduler: recordatorios, vencimientos, escalamientos y cola de correo. Protegido con CRON_SECRET. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("No autorizado", { status: 401 });
  return Response.json(await runTick());
}
