/**
 * Comprobantes. Admite el formato usado hoy por Elemento («2-58745» = PV 2, número 58745)
 * y el formato fiscal completo («A-0002-00058745»). La referencia inequívoca se compone de
 * sociedad + tipo + letra + punto de venta + número.
 */
export type ParsedDoc = { letter?: string; pointOfSale: number; number: number };

export function parseDocNumber(raw: string): ParsedDoc | null {
  const s = raw.trim().toUpperCase().replace(/\s+/g, "");
  let m = s.match(/^([ABCEM])-?(\d{1,5})-(\d{1,8})$/);
  if (m) return { letter: m[1], pointOfSale: Number(m[2]), number: Number(m[3]) };
  m = s.match(/^(\d{1,5})-(\d{1,8})$/);
  if (m) return { pointOfSale: Number(m[1]), number: Number(m[2]) };
  return null;
}

export function formatDoc(d: { docType?: string | null; letter?: string | null; pointOfSale?: number | null; number?: number | null }): string {
  if (d.pointOfSale == null || d.number == null) return "—";
  const pv = String(d.pointOfSale).padStart(4, "0");
  const nro = String(d.number).padStart(8, "0");
  return `${d.docType ?? ""} ${d.letter ?? ""} ${pv}-${nro}`.replace(/\s+/g, " ").trim();
}
/** Formato corto tradicional de Elemento: «2-58745». */
export function shortDoc(pointOfSale?: number | null, number?: number | null) {
  return pointOfSale == null || number == null ? "—" : `${pointOfSale}-${number}`;
}

export function isValidCuit(cuit: string): boolean {
  const c = cuit.replace(/\D/g, "");
  if (c.length !== 11) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((acc, wi, i) => acc + wi * Number(c[i]), 0);
  let dv = 11 - (sum % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(c[10]);
}
