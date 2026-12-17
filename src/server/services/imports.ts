/**
 * Importaciones con vista previa, validación de errores y control de duplicados.
 * Flujo: previewImport (no escribe) → commitImport (transacción, solo filas válidas).
 */
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db";
import * as s from "../db/schema";
import { isValidCuit, parseDocNumber } from "@/lib/documents";
import { audit } from "./audit";
import { nextNumber } from "./numbering";
import { BusinessError } from "./errors";

export type RowResult = { row: number; data: Record<string, string>; errors: string[]; duplicate: boolean; action: "CREAR" | "ACTUALIZAR" | "OMITIR" };
type Importer = { label: string; columns: string[]; check: (tx: Tx, rows: Record<string, string>[]) => Promise<RowResult[]>; commit: (tx: Tx, rows: RowResult[], userId: string) => Promise<number> };

const req = (r: Record<string, string>, cols: string[]) => cols.filter((c) => !r[c]?.trim()).map((c) => `Falta «${c}»`);
const num = (v: string) => Number(String(v).replace(/\./g, "").replace(",", "."));
const isoDate = (v: string) => { const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : v; };

export const IMPORTERS: Record<string, Importer> = {
  clientes: {
    label: "Clientes", columns: ["codigo", "razon_social", "cuit", "email", "telefono", "direccion", "localidad", "provincia"],
    async check(tx, rows) {
      const codes = rows.map((r) => r.codigo?.toUpperCase()).filter(Boolean);
      const existing = codes.length ? await tx.select({ code: s.customers.code }).from(s.customers).where(inArray(s.customers.code, codes)) : [];
      const seen = new Set<string>();
      return rows.map((r, i) => {
        const errors = req(r, ["codigo", "razon_social", "cuit"]);
        if (r.cuit && !isValidCuit(r.cuit)) errors.push("CUIT inválido");
        const code = r.codigo?.toUpperCase();
        const dupFile = seen.has(code); seen.add(code);
        if (dupFile) errors.push("Código repetido en el archivo");
        const exists = existing.some((e) => e.code === code);
        return { row: i + 2, data: r, errors, duplicate: exists, action: errors.length ? "OMITIR" : exists ? "ACTUALIZAR" : "CREAR" };
      });
    },
    async commit(tx, rows) {
      let n = 0;
      for (const { data: r } of rows) {
        const vals = { code: r.codigo.toUpperCase(), businessName: r.razon_social, cuit: r.cuit.replace(/\D/g, ""), email: r.email || null, phone: r.telefono || null, source: "IMPORT" };
        const [c] = await tx.insert(s.customers).values(vals).onConflictDoUpdate({ target: s.customers.code, set: { businessName: vals.businessName, cuit: vals.cuit, email: vals.email, phone: vals.phone } }).returning();
        if (r.direccion) await tx.insert(s.customerAddresses).values({ customerId: c.id, street: r.direccion, city: r.localidad || null, province: r.provincia || null });
        n++;
      }
      return n;
    },
  },
  articulos: {
    label: "Artículos", columns: ["codigo", "descripcion", "unidad", "maneja_lotes"],
    async check(tx, rows) {
      const codes = rows.map((r) => r.codigo?.toUpperCase()).filter(Boolean);
      const existing = codes.length ? await tx.select({ code: s.products.code }).from(s.products).where(inArray(s.products.code, codes)) : [];
      return rows.map((r, i) => {
        const errors = req(r, ["codigo", "descripcion"]);
        const exists = existing.some((e) => e.code === r.codigo?.toUpperCase());
        return { row: i + 2, data: r, errors, duplicate: exists, action: errors.length ? "OMITIR" : exists ? "ACTUALIZAR" : "CREAR" };
      });
    },
    async commit(tx, rows) {
      for (const { data: r } of rows) {
        const vals = { code: r.codigo.toUpperCase(), description: r.descripcion, uom: r.unidad || "PAR", isBatchManaged: /^(si|sí|s|1|true)$/i.test(r.maneja_lotes ?? "") };
        await tx.insert(s.products).values(vals).onConflictDoUpdate({ target: s.products.code, set: { description: vals.description, uom: vals.uom, isBatchManaged: vals.isBatchManaged } });
      }
      return rows.length;
    },
  },
  almacenes: {
    label: "Almacenes", columns: ["codigo", "nombre"],
    async check(tx, rows) {
      const existing = await tx.select({ code: s.warehouses.code }).from(s.warehouses);
      return rows.map((r, i) => {
        const errors = req(r, ["codigo", "nombre"]);
        const exists = existing.some((e) => e.code === r.codigo);
        return { row: i + 2, data: r, errors, duplicate: exists, action: errors.length ? "OMITIR" : exists ? "ACTUALIZAR" : "CREAR" };
      });
    },
    async commit(tx, rows) {
      for (const { data: r } of rows) await tx.insert(s.warehouses).values({ code: r.codigo, name: r.nombre }).onConflictDoUpdate({ target: s.warehouses.code, set: { name: r.nombre } });
      return rows.length;
    },
  },
  vendedores: {
    label: "Asignación de vendedores / analistas / cuentas corrientes", columns: ["codigo_cliente", "usuario", "tipo"],
    async check(tx, rows) {
      const custs = await tx.select({ code: s.customers.code }).from(s.customers);
      const us = await tx.select({ u: s.users.username }).from(s.users);
      return rows.map((r, i) => {
        const errors = req(r, ["codigo_cliente", "usuario", "tipo"]);
        if (r.codigo_cliente && !custs.some((c) => c.code === r.codigo_cliente.toUpperCase())) errors.push("Cliente inexistente");
        if (r.usuario && !us.some((u) => u.u === r.usuario.toLowerCase())) errors.push("Usuario inexistente (debe crearse antes)");
        if (r.tipo && !["VENDEDOR", "ANALISTA", "CTA_CTE"].includes(r.tipo.toUpperCase())) errors.push("Tipo debe ser VENDEDOR, ANALISTA o CTA_CTE");
        return { row: i + 2, data: r, errors, duplicate: false, action: errors.length ? "OMITIR" : "CREAR" };
      });
    },
    async commit(tx, rows) {
      for (const { data: r } of rows) {
        const [c] = await tx.select().from(s.customers).where(eq(s.customers.code, r.codigo_cliente.toUpperCase()));
        const [u] = await tx.select().from(s.users).where(eq(s.users.username, r.usuario.toLowerCase()));
        const kind = r.tipo.toUpperCase();
        if (kind === "VENDEDOR") await tx.delete(s.customerAssignments).where(and(eq(s.customerAssignments.customerId, c.id), eq(s.customerAssignments.kind, "VENDEDOR")));
        await tx.insert(s.customerAssignments).values({ customerId: c.id, userId: u.id, kind }).onConflictDoNothing();
      }
      return rows.length;
    },
  },
  comprobantes: {
    label: "Comprobantes (una fila por línea)", columns: ["sociedad", "tipo", "letra", "comprobante", "fecha", "codigo_cliente", "codigo_articulo", "cantidad", "precio_unitario", "descuento", "moneda"],
    async check(tx, rows) {
      const comps = await tx.select().from(s.companies);
      const custs = await tx.select({ code: s.customers.code }).from(s.customers);
      const prods = await tx.select({ code: s.products.code }).from(s.products);
      return Promise.all(rows.map(async (r, i) => {
        const errors = req(r, ["sociedad", "tipo", "comprobante", "fecha", "codigo_cliente", "codigo_articulo", "cantidad", "precio_unitario"]);
        const comp = comps.find((c) => c.code === r.sociedad?.toUpperCase());
        if (r.sociedad && !comp) errors.push("Sociedad inexistente (STS / RIAG)");
        const p = r.comprobante ? parseDocNumber(r.comprobante) : null;
        if (r.comprobante && !p) errors.push("Formato de comprobante inválido");
        if (r.codigo_cliente && !custs.some((c) => c.code === r.codigo_cliente.toUpperCase())) errors.push("Cliente inexistente");
        if (r.codigo_articulo && !prods.some((c) => c.code === r.codigo_articulo.toUpperCase())) errors.push("Artículo inexistente");
        if (r.cantidad && !(num(r.cantidad) > 0)) errors.push("Cantidad inválida");
        let duplicate = false;
        if (comp && p) {
          const [d] = await tx.select({ id: s.sourceDocuments.id }).from(s.sourceDocuments).where(and(eq(s.sourceDocuments.companyId, comp.id), eq(s.sourceDocuments.docType, r.tipo.toUpperCase()),
            eq(s.sourceDocuments.letter, (p.letter ?? r.letra ?? "A").toUpperCase()), eq(s.sourceDocuments.pointOfSale, p.pointOfSale), eq(s.sourceDocuments.number, p.number)));
          duplicate = !!d;
        }
        return { row: i + 2, data: r, errors, duplicate, action: errors.length ? "OMITIR" : duplicate ? "OMITIR" : "CREAR" } as RowResult;
      }));
    },
    async commit(tx, rows) {
      const groups = new Map<string, Record<string, string>[]>();
      for (const { data: r } of rows) { const k = `${r.sociedad}|${r.tipo}|${r.letra}|${r.comprobante}`.toUpperCase(); groups.set(k, [...(groups.get(k) ?? []), r]); }
      let n = 0;
      for (const lines of groups.values()) {
        const h = lines[0]; const p = parseDocNumber(h.comprobante)!;
        const [comp] = await tx.select().from(s.companies).where(eq(s.companies.code, h.sociedad.toUpperCase()));
        const [cust] = await tx.select().from(s.customers).where(eq(s.customers.code, h.codigo_cliente.toUpperCase()));
        const total = lines.reduce((a, l) => a + num(l.cantidad) * num(l.precio_unitario) * (1 - num(l.descuento || "0") / 100), 0);
        const [doc] = await tx.insert(s.sourceDocuments).values({ companyId: comp.id, customerId: cust.id, docType: h.tipo.toUpperCase(), letter: (p.letter ?? h.letra ?? "A").toUpperCase(),
          pointOfSale: p.pointOfSale, number: p.number, issueDate: isoDate(h.fecha), currency: h.moneda || "ARS", total: total.toFixed(2), source: "IMPORT" }).onConflictDoNothing().returning();
        if (!doc) continue;
        for (const [j, l] of lines.entries()) {
          const [prod] = await tx.select().from(s.products).where(eq(s.products.code, l.codigo_articulo.toUpperCase()));
          await tx.insert(s.sourceDocumentLines).values({ sourceDocumentId: doc.id, lineNum: j + 1, productId: prod.id, quantity: String(num(l.cantidad)), unitPrice: String(num(l.precio_unitario)), discountPct: String(num(l.descuento || "0")) });
        }
        n++;
      }
      return n;
    },
  },
  invgate: {
    label: "Histórico InvGate (sin disparar circuitos)", columns: ["ticket_original", "codigo_cliente", "usuario_solicitante", "codigo_motivo", "estado", "fecha_creacion", "fecha_cierre", "responsable", "descripcion", "comentarios"],
    async check(tx, rows) {
      const legacy = await tx.select({ l: s.tickets.legacyNumber }).from(s.tickets).where(eq(s.tickets.isHistorical, true));
      const custs = await tx.select({ code: s.customers.code }).from(s.customers);
      const reasons = await tx.select({ code: s.creditNoteReasons.code }).from(s.creditNoteReasons);
      return rows.map((r, i) => {
        const errors = req(r, ["ticket_original", "codigo_cliente", "codigo_motivo", "fecha_creacion"]);
        if (r.codigo_cliente && !custs.some((c) => c.code === r.codigo_cliente.toUpperCase())) errors.push("Cliente inexistente");
        if (r.codigo_motivo && !reasons.some((c) => c.code === r.codigo_motivo.padStart(2, "0"))) errors.push("Motivo inexistente (01 a 13)");
        const dup = legacy.some((l) => l.l === r.ticket_original);
        return { row: i + 2, data: r, errors, duplicate: dup, action: errors.length || dup ? "OMITIR" : "CREAR" };
      });
    },
    async commit(tx, rows, userId) {
      const [sts] = await tx.select().from(s.companies).where(eq(s.companies.code, "STS"));
      for (const { data: r } of rows) {
        const [cust] = await tx.select().from(s.customers).where(eq(s.customers.code, r.codigo_cliente.toUpperCase()));
        const [reason] = await tx.select().from(s.creditNoteReasons).where(eq(s.creditNoteReasons.code, r.codigo_motivo.padStart(2, "0")));
        const [req] = r.usuario_solicitante ? await tx.select().from(s.users).where(eq(s.users.username, r.usuario_solicitante.toLowerCase())) : [];
        const created = new Date(isoDate(r.fecha_creacion) + "T12:00:00-03:00");
        const number = await nextNumber(tx, "HIS", created.getFullYear());
        const closed = /cerrad|resuelt|complet/i.test(r.estado ?? "");
        const [t] = await tx.insert(s.tickets).values({
          number, year: created.getFullYear(), seq: Number(number.slice(-6)), status: closed ? "COMPLETADA" : "CANCELADA", operationalStatus: closed ? "COMPLETADA" : "CANCELADA",
          requesterId: req?.id ?? userId, origin: "RECLAMO_CLIENTE", customerId: cust.id, companyId: sts.id, reasonId: reason.id,
          description: r.descripcion || `Ticket histórico InvGate ${r.ticket_original}`, isHistorical: true, legacyNumber: r.ticket_original,
          currentStageName: `Histórico InvGate — estado original: ${r.estado || "s/d"}${r.responsable ? ` — responsable: ${r.responsable}` : ""}`,
          createdAt: created, closedAt: r.fecha_cierre ? new Date(isoDate(r.fecha_cierre) + "T12:00:00-03:00") : null,
        }).returning();
        if (r.comentarios) await tx.insert(s.ticketComments).values({ ticketId: t.id, kind: "SISTEMA", body: `[Importado de InvGate] ${r.comentarios}` });
        await tx.insert(s.ticketHistory).values({ ticketId: t.id, userId, action: "MIGRACION", description: `Importado desde InvGate (ticket ${r.ticket_original}). No dispara aprobaciones, notificaciones ni emisiones.` });
      }
      return rows.length;
    },
  },
};

export async function previewImport(tx: Tx, kind: string, rows: Record<string, string>[]) {
  const imp = IMPORTERS[kind];
  if (!imp) throw new BusinessError("Tipo de importación desconocido.");
  if (rows.length > 5000) throw new BusinessError("Máximo 5000 filas por archivo.");
  return imp.check(tx, rows);
}

export async function commitImport(tx: Tx, kind: string, rows: Record<string, string>[], userId: string) {
  const checked = await previewImport(tx, kind, rows);
  const valid = checked.filter((r) => r.action !== "OMITIR");
  const n = await IMPORTERS[kind].commit(tx, valid, userId);
  await audit(tx, { userId, action: "IMPORT", entity: kind, newValue: { total: rows.length, imported: n, skipped: checked.length - valid.length } });
  return { imported: n, skipped: checked.length - valid.length };
}
