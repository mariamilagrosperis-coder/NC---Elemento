import ExcelJS from "exceljs";

/** Lee CSV (coma o punto y coma) o XLSX y devuelve filas con encabezados normalizados. */
export async function parseTabular(buf: Buffer, filename: string): Promise<Record<string, string>[]> {
  if (/\.xlsx$/i.test(filename)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.worksheets[0];
    const rows: Record<string, string>[] = [];
    let headers: string[] = [];
    ws.eachRow((row, i) => {
      const vals = (row.values as unknown[]).slice(1).map((v) => cellText(v));
      if (i === 1) headers = vals.map(normHeader);
      else if (vals.some((v) => v !== "")) rows.push(Object.fromEntries(headers.map((h, j) => [h, vals[j] ?? ""])));
    });
    return rows;
  }
  const text = buf.toString("utf8").replace(/^\uFEFF/, "");
  const delim = (text.split("\n")[0].match(/;/g)?.length ?? 0) > (text.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const lines = parseCsv(text, delim);
  const headers = (lines.shift() ?? []).map(normHeader);
  return lines.filter((l) => l.some((v) => v.trim() !== "")).map((l) => Object.fromEntries(headers.map((h, j) => [h, (l[j] ?? "").trim()])));
}
function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object" && v && "text" in v) return String((v as { text: string }).text);
  if (typeof v === "object" && v && "result" in v) return String((v as { result: unknown }).result);
  return String(v).trim();
}
export function normHeader(h: string) {
  return h.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}
function parseCsv(text: string, d: string): string[][] {
  const out: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out;
}

export async function toXlsx(sheetName: string, columns: { header: string; key: string; width?: number }[], rows: Record<string, unknown>[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ELEMENTO | Gestión de Notas de Crédito";
  const ws = wb.addWorksheet(sheetName);
  ws.columns = columns.map((c) => ({ ...c, width: c.width ?? 18 }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC1121F" } };
  rows.forEach((r) => ws.addRow(r));
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export function toCsv(columns: { header: string; key: string }[], rows: Record<string, unknown>[]) {
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "\uFEFF" + [columns.map((c) => esc(c.header)).join(";"), ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(";"))].join("\r\n");
}
