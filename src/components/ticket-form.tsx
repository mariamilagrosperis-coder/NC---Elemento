"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveTicketAction, customerDocsAction, searchCustomersAction } from "@/app/actions/tickets";
import { ORIGINS, PRIORITIES, DOC_TYPES, ATTACHMENT_CATEGORIES, WITHDRAWAL_MISMATCH_MSG } from "@/lib/constants";
import { fmtDate, fmtMoney } from "@/lib/format";

export type ReasonOpt = { id: string; code: string; name: string; description: string; usageHelp: string; withdrawalRule: string; requiresDocument: boolean; itemFields: string[]; requiredFields: string[]; isEnabled: boolean; pendingNote: string | null; referenceWarehouse: string | null; billingCondition: string | null };
type Item = Record<string, string>;
type Doc = Awaited<ReturnType<typeof customerDocsAction>>[number];

const ITEM_LABELS: Record<string, string> = {
  qtyInvoiced: "Cant. facturada", qtyClaimed: "Cant. reclamada", qtyToReturn: "Cant. a devolver", unitPriceOriginal: "Precio original", unitPriceCorrect: "Precio correcto",
  priceList: "Lista de precios", commercialPriority: "Prioridad comercial", discountOriginal: "Desc. original %", discountCorrect: "Desc. correcto %", estimatedAmount: "Importe NC",
  commercialAgreement: "Acuerdo comercial", batch: "Lote", warehouseCode: "Almacén", notes: "Observaciones",
};
const NUMERIC = ["qtyInvoiced", "qtyClaimed", "qtyToReturn", "unitPriceOriginal", "unitPriceCorrect", "discountOriginal", "discountCorrect", "estimatedAmount"];

export type TicketFormInitial = {
  ticketId?: string; origin?: string; customer?: { id: string; code: string; name: string } | null; companyId?: string; reasonId?: string; docType?: string; docRef?: string; docDate?: string;
  description?: string; withdrawal?: boolean; scope?: string; priority?: string; estimatedAmount?: string; currency?: string; requiresLogistics?: boolean; items?: Item[];
};

export function TicketForm({ reasons, companies, initial }: { reasons: ReasonOpt[]; companies: { id: string; code: string; name: string }[]; initial?: TicketFormInitial }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [origin, setOrigin] = useState(initial?.origin ?? "RECLAMO_CLIENTE");
  const [customer, setCustomer] = useState(initial?.customer ?? null);
  const [custQ, setCustQ] = useState(""); const [custOpts, setCustOpts] = useState<{ id: string; code: string; name: string; cuit: string }[]>([]);
  const [companyId, setCompanyId] = useState(initial?.companyId ?? companies[0]?.id ?? "");
  const [reasonId, setReasonId] = useState(initial?.reasonId ?? "");
  const [docType, setDocType] = useState(initial?.docType ?? "FC");
  const [docRef, setDocRef] = useState(initial?.docRef ?? ""); const [docDate, setDocDate] = useState(initial?.docDate ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [withdrawal, setWithdrawal] = useState(initial?.withdrawal ?? false);
  const [scope, setScope] = useState(initial?.scope ?? "TOTAL");
  const [priority, setPriority] = useState(initial?.priority ?? "MEDIA");
  const [amount, setAmount] = useState(initial?.estimatedAmount ?? ""); const [currency, setCurrency] = useState(initial?.currency ?? "ARS");
  const [requiresLogistics, setRequiresLogistics] = useState(initial?.requiresLogistics ?? false);
  const [items, setItems] = useState<Item[]>(initial?.items ?? []);
  const [docs, setDocs] = useState<Doc[]>([]); const [selectedDoc, setSelectedDoc] = useState<Doc | null>(null);
  const [files, setFiles] = useState<{ file: File; category: string }[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({}); const [warnings, setWarnings] = useState<string[]>([]);
  const [formError, setFormError] = useState(""); const [confirmDup, setConfirmDup] = useState(false);

  const reason = useMemo(() => reasons.find((r) => r.id === reasonId), [reasons, reasonId]);
  const itemFields = reason?.itemFields?.length ? reason.itemFields : ["qtyInvoiced", "qtyClaimed", "estimatedAmount", "notes"];
  const withdrawalError = reason && ((reason.withdrawalRule === "NO_PERMITIDO" && withdrawal) || (reason.withdrawalRule === "REQUERIDO" && !withdrawal)) ? WITHDRAWAL_MISMATCH_MSG : "";

  useEffect(() => {
    if (custQ.length < 2) { setCustOpts([]); return; }
    const t = setTimeout(() => searchCustomersAction(custQ).then(setCustOpts), 250);
    return () => clearTimeout(t);
  }, [custQ]);
  useEffect(() => { if (customer) customerDocsAction(customer.id, companyId).then(setDocs); else setDocs([]); }, [customer, companyId]);

  function pickDoc(id: string) {
    const d = docs.find((x) => x.id === id) ?? null;
    setSelectedDoc(d);
    if (d) { setDocType(d.docType); setDocRef(`${d.pointOfSale}-${d.number}`); setDocDate(d.issueDate); setCurrency(d.currency); }
  }
  function addLine(from?: Doc["lines"][number]) {
    setItems((x) => [...x, from ? { productCode: from.productCode, description: from.description, uom: from.uom, qtyInvoiced: String(from.qty), unitPriceOriginal: String(from.price), discountOriginal: String(from.discount), priceList: from.priceList ?? "" } : { productCode: "" }]);
    setScope("PARCIAL");
  }
  const setItem = (i: number, k: string, v: string) => setItems((x) => x.map((it, j) => {
    if (j !== i) return it;
    const n = { ...it, [k]: v };
    if ((k === "qtyClaimed" || k === "unitPriceOriginal") && n.qtyClaimed && n.unitPriceOriginal && itemFields.includes("estimatedAmount") && !it.__manualAmount)
      n.estimatedAmount = String(Math.round(Number(n.qtyClaimed) * Number(n.unitPriceOriginal) * 100) / 100);
    if (k === "estimatedAmount") n.__manualAmount = "1";
    if (k === "qtyClaimed" && itemFields.includes("qtyToReturn") && (!it.qtyToReturn || it.qtyToReturn === it.qtyClaimed)) n.qtyToReturn = v;
    return n;
  }));
  const itemsTotal = items.reduce((a, i) => a + Number(i.estimatedAmount || 0), 0);

  function submit(send: boolean) {
    setFormError(""); setErrors({});
    const local: Record<string, string> = {};
    if (send) {
      if (!customer) local.customerId = "Seleccione un cliente.";
      if (!reason) local.reasonId = "Seleccione un motivo.";
      if (description.trim().length < 10) local.description = "Describa el reclamo (mínimo 10 caracteres).";
      if (withdrawalError) local.withdrawal = withdrawalError;
      if (scope === "PARCIAL" && !items.length) local.items = "Agregue los artículos de la NC parcial.";
      if (items.some((i) => Object.entries(i).some(([k, v]) => NUMERIC.includes(k) && v !== "" && Number(v) < 0))) local.items = "No se admiten cantidades ni importes negativos.";
    } else if (!customer || !reason) { local.customerId = !customer ? "Para guardar un borrador seleccione al menos cliente y motivo." : ""; local.reasonId = !reason ? "Seleccione un motivo." : ""; }
    if (Object.values(local).some(Boolean)) { setErrors(local); setFormError("Revise los campos marcados."); return; }
    const payload = {
      origin, customerId: customer!.id, companyId, reasonId, docType: docRef ? docType : undefined, docRef: docRef || undefined, docDate: docDate || undefined,
      description, withdrawal, scope, priority, estimatedAmount: amount !== "" ? amount : itemsTotal || undefined, currency, requiresLogistics, confirmDuplicate: confirmDup,
      items: items.map(({ __manualAmount, ...i }) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== ""))),
    };
    const fd = new FormData();
    fd.set("payload", JSON.stringify(payload)); fd.set("submit", send ? "1" : "0");
    if (initial?.ticketId) fd.set("ticketId", initial.ticketId);
    files.forEach((f) => { fd.append("files", f.file); fd.append("categories", f.category); });
    start(async () => {
      const r = await saveTicketAction(fd);
      if (r.ok) router.push(`/solicitudes/${(r.data as { id: string }).id}?creado=${send ? 1 : 0}`);
      else { setFormError(r.error); setErrors(r.fieldErrors ?? {}); setWarnings(r.warnings ?? []); }
    });
  }

  const E = ({ k }: { k: string }) => (errors[k] ? <p className="err">{errors[k]}</p> : null);
  return (
    <div className="space-y-6">
      <section className="card">
        <div className="card-h"><h2 className="card-t">1. Cliente y comprobante</h2></div>
        <div className="card-b grid gap-4 md:grid-cols-3">
          <div>
            <label className="label">Origen de la solicitud *</label>
            <select className="input" value={origin} onChange={(e) => setOrigin(e.target.value)}>{Object.entries(ORIGINS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
          <div className="relative md:col-span-2">
            <label className="label">Cliente * <span className="font-normal text-gray-400">(código, razón social o CUIT)</span></label>
            {customer ? (
              <div className="flex items-center justify-between rounded-lg border border-gray-300 px-3 py-2 text-sm"><span><b>{customer.code}</b> · {customer.name}</span>
                <button type="button" className="text-xs text-brand-700" onClick={() => { setCustomer(null); setSelectedDoc(null); }}>Cambiar</button></div>
            ) : (
              <>
                <input className="input" value={custQ} onChange={(e) => setCustQ(e.target.value)} placeholder="Escriba al menos 2 caracteres…" />
                {custOpts.length > 0 && <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border bg-white shadow-lg">{custOpts.map((c) => (
                  <li key={c.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50" onClick={() => { setCustomer(c); setCustQ(""); setCustOpts([]); }}>
                    <b>{c.code}</b> · {c.name} <span className="text-xs text-gray-500">CUIT {c.cuit}</span></button></li>))}</ul>}
              </>
            )}
            <E k="customerId" />
          </div>
          <div>
            <label className="label">Sociedad *</label>
            <select className="input" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>{companies.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select>
          </div>
          <div className="md:col-span-2">
            <label className="label">Seleccionar comprobante del cliente <span className="font-normal text-gray-400">(completa datos y artículos automáticamente)</span></label>
            <select className="input" value={selectedDoc?.id ?? ""} onChange={(e) => pickDoc(e.target.value)} disabled={!customer}>
              <option value="">{customer ? (docs.length ? "— Elegir comprobante —" : "Sin comprobantes cargados para esta sociedad") : "Seleccione primero un cliente"}</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.docType} {d.letter} {d.pointOfSale}-{d.number} · {fmtDate(d.issueDate)} · {fmtMoney(d.total, d.currency)}</option>)}
            </select>
          </div>
          <div><label className="label">Tipo de comprobante</label><select className="input" value={docType} onChange={(e) => setDocType(e.target.value)}>{Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{k} — {v}</option>)}</select><E k="docType" /></div>
          <div><label className="label">Número de comprobante {reason?.requiresDocument !== false && "*"}</label><input className="input" value={docRef} onChange={(e) => setDocRef(e.target.value)} placeholder="Ej.: 2-58745 o A-0002-00058745" /><p className="hint">PV-Número. La letra puede indicarse como prefijo.</p><E k="docRef" /></div>
          <div><label className="label">Fecha del comprobante</label><input type="date" className="input" value={docDate} onChange={(e) => setDocDate(e.target.value)} /><E k="docDate" /></div>
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h2 className="card-t">2. Motivo y detalle del reclamo</h2></div>
        <div className="card-b grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="label">Motivo de nota de crédito *</label>
            <select className="input" value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
              <option value="">— Seleccione —</option>
              {reasons.map((r) => <option key={r.id} value={r.id} disabled={!r.isEnabled}>{r.code} – {r.name}{!r.isEnabled ? " (pendiente de configuración)" : ""}</option>)}
            </select><E k="reasonId" />
            <p className="hint">Una solicitud corresponde a un único motivo. Si el reclamo tiene varios motivos, cree solicitudes separadas.</p>
          </div>
          <div><label className="label">Prioridad de gestión</label><select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          {reason && (
            <div className="rounded-lg border border-brand-100 bg-brand-50/60 p-4 text-sm md:col-span-3">
              <div className="font-semibold text-brand-800">{reason.code} – {reason.name}</div>
              <p className="mt-1 text-gray-700">{reason.description}</p>
              <p className="mt-1 text-gray-700"><b>Cuándo usarlo:</b> {reason.usageHelp}</p>
              <p className="mt-1 text-xs text-gray-600">Condición para emitir la NC: {reason.billingCondition ?? "—"}{reason.referenceWarehouse ? ` · Almacén de referencia: ${reason.referenceWarehouse}` : ""}</p>
            </div>
          )}
          <div className="md:col-span-3"><label className="label">Descripción detallada del reclamo *</label>
            <textarea className="input min-h-[110px]" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Qué ocurrió, qué informó el cliente, cantidades, contexto…" /><E k="description" /></div>
          <div>
            <label className="label">Retiro de mercadería *</label>
            <div className="flex gap-4 pt-1 text-sm">
              <label className="flex items-center gap-2"><input type="radio" checked={withdrawal} onChange={() => setWithdrawal(true)} /> Sí</label>
              <label className="flex items-center gap-2"><input type="radio" checked={!withdrawal} onChange={() => setWithdrawal(false)} /> No</label>
            </div>
            {(withdrawalError || errors.withdrawal) && <p className="err" role="alert">{withdrawalError || errors.withdrawal}</p>}
            {reason?.withdrawalRule === "EVALUAR" && <p className="hint">Este motivo requiere evaluar el retiro caso por caso.</p>}
          </div>
          <div><label className="label">Alcance *</label>
            <div className="flex gap-4 pt-1 text-sm"><label className="flex items-center gap-2"><input type="radio" checked={scope === "TOTAL"} onChange={() => setScope("TOTAL")} /> Total del comprobante</label>
              <label className="flex items-center gap-2"><input type="radio" checked={scope === "PARCIAL"} onChange={() => setScope("PARCIAL")} /> Parcial (por artículos)</label></div></div>
          {reason && ["04", "05", "08"].includes(reason.code) && (
            <div><label className="label">¿Implica movimiento físico / logística?</label>
              <label className="flex items-center gap-2 pt-1 text-sm"><input type="checkbox" checked={requiresLogistics} onChange={(e) => setRequiresLogistics(e.target.checked)} /> Sí, requiere intervención logística</label>
              <p className="hint">No todo faltante implica un ingreso físico de mercadería.</p></div>
          )}
          <div><label className="label">Importe estimado {reason?.requiredFields?.includes("estimatedAmount") && "*"}</label>
            <div className="flex gap-2"><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={itemsTotal ? `Suma de artículos: ${itemsTotal.toFixed(2)}` : "0,00"} />
              <select className="input w-24" value={currency} onChange={(e) => setCurrency(e.target.value)}><option>ARS</option><option>USD</option></select></div><E k="estimatedAmount" /></div>
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h2 className="card-t">3. Detalle de artículos {scope === "PARCIAL" && "*"}</h2>
          <div className="flex gap-2">
            {selectedDoc && <select className="input w-auto text-xs" value="" onChange={(e) => { const l = selectedDoc.lines[Number(e.target.value)]; if (l) addLine(l); }}>
              <option value="">+ Agregar artículo del comprobante</option>{selectedDoc.lines.map((l, i) => <option key={i} value={i}>{l.productCode} · {l.description} ({l.qty})</option>)}</select>}
            {selectedDoc && <button type="button" className="btn-secondary btn-sm" onClick={() => selectedDoc.lines.forEach((l) => addLine(l))}>Agregar todos</button>}
            <button type="button" className="btn-secondary btn-sm" onClick={() => addLine()}>+ Línea manual</button>
          </div></div>
        <div className="card-b overflow-x-auto">
          {items.length === 0 ? <p className="muted">Sin artículos. {scope === "PARCIAL" ? "Para una NC parcial es obligatorio indicar los códigos." : "Opcional para NC total."}</p> : (
            <table className="table">
              <thead><tr><th>Código *</th><th>Descripción</th>{itemFields.map((f) => <th key={f}>{ITEM_LABELS[f] ?? f}</th>)}<th></th></tr></thead>
              <tbody>{items.map((it, i) => (
                <tr key={i}>
                  <td><input className="input w-28" value={it.productCode ?? ""} onChange={(e) => setItem(i, "productCode", e.target.value.toUpperCase())} /></td>
                  <td><input className="input w-48" value={it.description ?? ""} onChange={(e) => setItem(i, "description", e.target.value)} /></td>
                  {itemFields.map((f) => <td key={f}><input className={`input ${NUMERIC.includes(f) ? "w-24 text-right" : "w-32"}`} inputMode={NUMERIC.includes(f) ? "decimal" : undefined} type={NUMERIC.includes(f) ? "number" : "text"} min={NUMERIC.includes(f) ? 0 : undefined} step="any" value={it[f] ?? ""} onChange={(e) => setItem(i, f, e.target.value)} /></td>)}
                  <td><button type="button" className="text-xs text-red-600" onClick={() => setItems((x) => x.filter((_, j) => j !== i))}>Quitar</button></td>
                </tr>))}</tbody>
            </table>)}
          <E k="items" />
          {Object.entries(errors).filter(([k]) => k.startsWith("items.")).map(([k, v]) => <p key={k} className="err">{v}</p>)}
          {items.length > 0 && <p className="mt-2 text-right text-sm text-gray-600">Importe estimado por artículos: <b>{fmtMoney(itemsTotal, currency)}</b></p>}
        </div>
      </section>

      <section className="card">
        <div className="card-h"><h2 className="card-t">4. Documentación adjunta</h2></div>
        <div className="card-b space-y-3">
          <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.xlsx,.xls,.csv,.docx,.eml,.msg" className="text-sm"
            onChange={(e) => { setFiles((x) => [...x, ...Array.from(e.target.files ?? []).map((file) => ({ file, category: file.type.startsWith("image/") ? "FOTOGRAFIA" : "DOCUMENTACION" }))]); e.target.value = ""; }} />
          <p className="hint">Facturas, remitos, fotografías, correos, acuerdos, Excel o PDF. Máximo 15 MB por archivo.</p>
          {files.map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-sm"><span className="truncate">{f.file.name}</span>
              <select className="input w-auto text-xs" value={f.category} onChange={(e) => setFiles((x) => x.map((y, j) => (j === i ? { ...y, category: e.target.value } : y)))}>{Object.entries(ATTACHMENT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <button type="button" className="text-xs text-red-600" onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>Quitar</button></div>))}
        </div>
      </section>

      {warnings.length > 0 && <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-800"><ul className="list-disc pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
      {errors.duplicate && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p>{errors.duplicate}</p>
          <label className="mt-2 flex items-center gap-2 font-medium"><input type="checkbox" checked={confirmDup} onChange={(e) => setConfirmDup(e.target.checked)} /> Verifiqué y confirmo que no es un duplicado</label>
        </div>)}
      {formError && <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700" role="alert">{formError}</div>}
      <div className="sticky bottom-0 -mx-4 flex flex-wrap justify-end gap-2 border-t border-gray-200 bg-white/95 p-4 backdrop-blur lg:-mx-8 lg:px-8">
        <button type="button" className="btn-secondary" disabled={pending} onClick={() => submit(false)}>Guardar borrador</button>
        <button type="button" className="btn-primary" disabled={pending || !!withdrawalError} onClick={() => submit(true)}>{pending ? "Enviando…" : "Enviar solicitud"}</button>
      </div>
    </div>
  );
}
