"use client";
import { useState, useTransition } from "react";
import { sapTestAction, sapInvoicesAction } from "@/app/actions/admin";
import type { SapDocument } from "@/server/integrations/sap/types";

export function SapPanel() {
  const [pending, start] = useTransition();
  const [company, setCompany] = useState<"STS" | "RIAG">("STS");
  const [card, setCard] = useState("C00101");
  const [out, setOut] = useState<string | null>(null);
  const [docs, setDocs] = useState<SapDocument[]>([]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div><label className="label">Sociedad</label><select className="input" value={company} onChange={(e) => setCompany(e.target.value as "STS" | "RIAG")}><option>STS</option><option>RIAG</option></select></div>
        <button className="btn-secondary" disabled={pending} onClick={() => start(async () => { const r = await sapTestAction(company); setOut(r.ok ? `${(r.data as any).ok ? "✓" : "✗"} ${(r.data as any).message}` : r.error); })}>Probar conexión</button>
        <div><label className="label">Código de cliente (CardCode)</label><input className="input" value={card} onChange={(e) => setCard(e.target.value)} /></div>
        <button className="btn-primary" disabled={pending} onClick={() => start(async () => { const r = await sapInvoicesAction(company, card); if (r.ok) { setDocs(r.data as SapDocument[]); setOut(`${(r.data as SapDocument[]).length} facturas`); } else setOut(r.error); })}>Consultar facturas</button>
      </div>
      {out && <p className="text-sm text-gray-700">{out}</p>}
      {docs.map((d) => (
        <details key={d.docEntry} className="rounded-lg border border-gray-200 p-3 text-sm"><summary className="cursor-pointer"><b>{d.docType} {d.letter} {d.pointOfSale}-{d.folioNumber}</b> · {d.docDate} · {d.currency} {d.docTotal.toLocaleString("es-AR")} · NC vinculadas: {d.linkedCreditNotes.length}</summary>
          <table className="table mt-2 text-xs"><thead><tr><th>Línea</th><th>Artículo</th><th className="text-right">Cant.</th><th className="text-right">Precio</th><th className="text-right">Desc. %</th></tr></thead>
            <tbody>{d.lines.map((l) => <tr key={l.lineNum}><td>{l.lineNum}</td><td>{l.itemCode} {l.description}</td><td className="text-right">{l.quantity}</td><td className="text-right">{l.price}</td><td className="text-right">{l.discountPercent}</td></tr>)}</tbody></table>
        </details>))}
    </div>
  );
}
