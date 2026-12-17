import "dotenv/config";
import { login } from "../src/server/auth/core";
import { db } from "../src/server/db";
import * as s from "../src/server/db/schema";
const pages = ["/", "/solicitudes", "/solicitudes?scope=mine", "/solicitudes/nueva", "/pendientes", "/aprobaciones", "/logistica", "/recepcion", "/facturacion", "/facturacion?vista=emitidas", "/calidad",
 "/clientes", "/comprobantes", "/vencimientos", "/reportes", "/reportes?vista=general", "/dashboard", "/notificaciones", "/admin", "/admin/usuarios", "/admin/roles", "/admin/motivos", "/admin/responsables",
 "/admin/sla", "/admin/calendario", "/admin/plantillas", "/admin/delegaciones", "/admin/importaciones", "/admin/maestros", "/admin/circuitos", "/integracion-sap", "/auditoria", "/auditoria?tab=accesos", "/perfil", "/api/export?format=csv"];
async function main() {
  const tickets = await db.select({ id: s.tickets.id }).from(s.tickets);
  const wfs = await db.select({ id: s.workflows.id }).from(s.workflows);
  const qc = await db.select({ id: s.qualityCases.id }).from(s.qualityCases);
  const custs = await db.select({ id: s.customers.id }).from(s.customers).limit(1);
  const all = [...pages, ...tickets.map((t) => `/solicitudes/${t.id}`), ...wfs.map((w) => `/admin/circuitos/${w.id}`), ...qc.map((q) => `/calidad/${q.id}`), `/clientes/${custs[0].id}`];
  for (const user of ["admin", "solicitante", "facturacion", "deposito"]) {
    const { token } = await login(user, "Elemento2026");
    let bad = 0;
    for (const p of all) {
      const r = await fetch("http://localhost:3100" + p, { headers: { cookie: `enc_session=${token}` }, redirect: "manual" });
      const body = await r.text();
      const err = r.status >= 500 || /Application error|Unhandled Runtime Error|Ocurrió un error inesperado/.test(body);
      if (err || (user === "admin" && r.status !== 200)) { bad++; console.log(user, p, r.status, err ? "ERROR" : ""); }
    }
    console.log(user, "páginas revisadas:", all.length, "con problemas:", bad);
  }
  process.exit(0);
}
main();
