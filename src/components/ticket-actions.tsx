"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { taskAction, respondInfoAction, cancelAction, commentAction, observerAction, reassignAction } from "@/app/actions/tickets";
import { logisticsAction, receptionAction, billingAction, rebillAction } from "@/app/actions/operations";
import { ACTIONS } from "@/server/workflow/types";
import { ATTACHMENT_CATEGORIES, LOGISTICS_STATUS, WITHDRAWAL_MISMATCH_MSG } from "@/lib/constants";

type R = { ok: boolean; error?: string } | undefined;
function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const exec = (fn: () => Promise<R>, okText = "Acción registrada.") => start(async () => {
    const r = await fn();
    if (r?.ok) { setMsg({ ok: true, text: okText }); router.refresh(); } else setMsg({ ok: false, text: r?.error ?? "Error" });
  });
  const Msg = () => (msg ? <p className={`mt-2 rounded-lg p-2.5 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`} role="status">{msg.text}</p> : null);
  return { pending, exec, Msg };
}

export function TaskActions({ ticketId, taskId, actions, stageName, onBehalfOf, help }: { ticketId: string; taskId: string; actions: string[]; stageName: string; onBehalfOf?: string | null; help?: string }) {
  const { pending, exec, Msg } = useAct();
  const [comment, setComment] = useState("");
  const [mode, setMode] = useState<string | null>(null);
  const simple = actions.filter((a) => ["APROBAR", "RECHAZAR", "VALIDAR", "COMPLETAR", "SOLICITAR_INFO"].includes(a));
  if (!simple.length) return null;
  const send = (action: string) => {
    if ((action === "RECHAZAR" || action === "SOLICITAR_INFO") && !comment.trim()) { setMode(action); return; }
    if (action === "RECHAZAR" && !confirm("El rechazo es definitivo: el solicitante deberá cancelar la solicitud. Para pedir correcciones use «Solicitar información». ¿Continuar?")) return;
    const fd = new FormData(); fd.set("ticketId", ticketId); fd.set("taskId", taskId); fd.set("action", action); fd.set("comment", comment);
    exec(() => taskAction(fd) as Promise<R>, action === "SOLICITAR_INFO" ? "Se solicitó información al solicitante." : "Acción registrada.");
  };
  return (
    <div className="rounded-xl border-2 border-brand-200 bg-brand-50/40 p-4">
      <div className="text-sm font-semibold text-brand-800">Acción requerida: {stageName}</div>
      {onBehalfOf && <p className="mt-1 text-xs text-gray-600">Actuás por delegación de {onBehalfOf}.</p>}
      {help && <p className="mt-1 text-xs text-gray-600">{help}</p>}
      <textarea className="input mt-3 min-h-[70px]" placeholder={mode === "RECHAZAR" ? "Justificación del rechazo (obligatoria)" : mode === "SOLICITAR_INFO" ? "¿Qué información necesitás? (obligatorio)" : "Comentario u observaciones (opcional)"}
        value={comment} onChange={(e) => setComment(e.target.value)} />
      {mode && !comment.trim() && <p className="err">{mode === "RECHAZAR" ? "El rechazo requiere una justificación." : "Indicá qué información necesitás."}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {simple.map((a) => (
          <button key={a} disabled={pending} onClick={() => send(a)} className={a === "RECHAZAR" ? "btn-danger" : a === "SOLICITAR_INFO" ? "btn-secondary" : "btn-primary"}>
            {ACTIONS[a as keyof typeof ACTIONS]}
          </button>))}
      </div>
      <Msg />
    </div>
  );
}

export function RespondInfo({ ticketId, requestId, question, current }: { ticketId: string; requestId: string; question: string; current: { estimatedAmount: string; description: string; docRef: string; withdrawal: boolean; withdrawalForbidden: boolean } }) {
  const { pending, exec, Msg } = useAct();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(current);
  return (
    <form className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4" onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget); fd.set("ticketId", ticketId); fd.set("requestId", requestId);
      if (edit) {
        const ch: Record<string, unknown> = {};
        if (v.estimatedAmount !== current.estimatedAmount) ch.estimatedAmount = Number(v.estimatedAmount);
        if (v.description !== current.description) ch.description = v.description;
        if (v.docRef !== current.docRef) ch.docRef = v.docRef;
        if (v.withdrawal !== current.withdrawal) ch.withdrawal = v.withdrawal;
        if (Object.keys(ch).length) fd.set("changes", JSON.stringify(ch));
      }
      exec(() => respondInfoAction(fd) as Promise<R>, "Respuesta enviada. La solicitud volvió al circuito.");
    }}>
      <div className="text-sm font-semibold text-amber-900">Se solicita información</div>
      <p className="mt-1 text-sm text-amber-900">«{question}»</p>
      <textarea name="response" required className="input mt-3 min-h-[70px]" placeholder="Tu respuesta" />
      <input type="file" name="files" multiple className="mt-2 text-sm" />
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} /> Corregir datos de la solicitud</label>
      {edit && (
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <div><label className="label">Importe estimado</label><input className="input" type="number" min={0} step="any" value={v.estimatedAmount} onChange={(e) => setV({ ...v, estimatedAmount: e.target.value })} /></div>
          <div><label className="label">Comprobante</label><input className="input" value={v.docRef} onChange={(e) => setV({ ...v, docRef: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className="label">Descripción</label><textarea className="input" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></div>
          <div><label className="label">Retiro de mercadería</label><select className="input" value={v.withdrawal ? "1" : "0"} onChange={(e) => setV({ ...v, withdrawal: e.target.value === "1" })}><option value="1">Sí</option><option value="0">No</option></select>
            {v.withdrawal && current.withdrawalForbidden && <p className="err">{WITHDRAWAL_MISMATCH_MSG}</p>}</div>
          <p className="text-xs text-amber-800 sm:col-span-2">Si modificás datos relevantes (importe, comprobante, retiro), las aprobaciones ya otorgadas se invalidan y deberán repetirse.</p>
        </div>)}
      <button className="btn-primary mt-3" disabled={pending}>Enviar respuesta</button>
      <Msg />
    </form>
  );
}

export function CancelTicket({ ticketId, rejected }: { ticketId: string; rejected?: boolean }) {
  const { pending, exec, Msg } = useAct();
  const [open, setOpen] = useState(!!rejected);
  if (!open) return <button className="btn-ghost btn-sm text-red-700" onClick={() => setOpen(true)}>Cancelar solicitud…</button>;
  return (
    <form className={`rounded-xl border p-4 ${rejected ? "border-red-200 bg-red-50" : "border-gray-200"}`} onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set("ticketId", ticketId); exec(() => cancelAction(fd) as Promise<R>, "Solicitud cancelada."); }}>
      {rejected && <p className="mb-2 text-sm font-semibold text-red-800">La solicitud fue rechazada definitivamente. Según el circuito vigente, el solicitante debe cancelarla.</p>}
      <input name="reason" required className="input" placeholder="Motivo de la cancelación" defaultValue={rejected ? "Rechazada por el aprobador" : ""} />
      <div className="mt-2 flex gap-2"><button className="btn-danger" disabled={pending}>Confirmar cancelación</button>{!rejected && <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Volver</button>}</div>
      <Msg />
    </form>
  );
}

export function CommentBox({ ticketId, users }: { ticketId: string; users: { username: string; name: string }[] }) {
  const { pending, exec, Msg } = useAct();
  const [body, setBody] = useState("");
  const m = body.match(/@([a-z0-9._-]*)$/i);
  const sugg = m ? users.filter((u) => u.username.startsWith(m[1].toLowerCase()) || u.name.toLowerCase().includes(m[1].toLowerCase())).slice(0, 6) : [];
  return (
    <form className="relative" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set("ticketId", ticketId); fd.set("body", body); exec(async () => { const r = await commentAction(fd) as R; if (r?.ok) { setBody(""); (e.target as HTMLFormElement).reset(); } return r; }, "Comentario agregado."); }}>
      <textarea className="input min-h-[70px]" placeholder="Escribí un comentario. Mencioná con @usuario" value={body} onChange={(e) => setBody(e.target.value)} />
      {sugg.length > 0 && <ul className="absolute z-10 rounded-lg border bg-white text-sm shadow">{sugg.map((u) => <li key={u.username}><button type="button" className="w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => setBody(body.replace(/@([a-z0-9._-]*)$/i, `@${u.username} `))}>@{u.username} · {u.name}</button></li>)}</ul>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input type="file" name="files" multiple className="text-xs" />
        <select name="category" className="input w-auto text-xs">{Object.entries(ATTACHMENT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn-primary btn-sm ml-auto" disabled={pending}>Publicar</button>
      </div>
      <Msg />
    </form>
  );
}

export function AddObserver({ ticketId, users, label = "Agregar observador", reassign }: { ticketId: string; users: { id: string; name: string }[]; label?: string; reassign?: boolean }) {
  const { pending, exec, Msg } = useAct();
  return (
    <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set("ticketId", ticketId); exec(() => (reassign ? reassignAction(fd) : observerAction(fd)) as Promise<R>); }}>
      <div className="flex gap-2"><select name="userId" className="input text-sm" required>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <button className="btn-secondary btn-sm" disabled={pending}>{label}</button></div>
      {reassign && <input name="reason" className="input text-sm" placeholder="Motivo de la reasignación" required />}
      <Msg />
    </form>
  );
}

type LogOp = { needsPickup: boolean; address: string | null; contactName: string | null; contactPhone: string | null; scheduledDate: string | null; carrier: string | null; status: string; pickedUpAt: string | null; incidents: string | null; observations: string | null };
export function LogisticsForm({ ticketId, op, items, defaultAddress }: { ticketId: string; op: LogOp; items: { id: string; productCode: string; qtyToReturn: string | null; qtyPickedUp: string | null }[]; defaultAddress?: string }) {
  const { pending, exec, Msg } = useAct();
  const [v, setV] = useState({ ...op, address: op.address ?? defaultAddress ?? "" });
  const [picked, setPicked] = useState<Record<string, string>>(Object.fromEntries(items.map((i) => [i.id, i.qtyPickedUp ?? i.qtyToReturn ?? ""])));
  const set = (k: keyof LogOp, val: unknown) => setV({ ...v, [k]: val });
  const data = () => ({ ...v, pickedQty: Object.fromEntries(Object.entries(picked).filter(([, q]) => q !== "").map(([k, q]) => [k, Number(q)])) });
  return (
    <div className="rounded-xl border-2 border-brand-200 bg-white p-4">
      <div className="mb-3 text-sm font-semibold text-brand-800">Gestión logística</div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label">¿Requiere retiro?</label><select className="input" value={v.needsPickup ? "1" : "0"} onChange={(e) => set("needsPickup", e.target.value === "1")}><option value="1">Sí</option><option value="0">No</option></select></div>
        <div><label className="label">Estado del retiro</label><select className="input" value={v.status} onChange={(e) => set("status", e.target.value)}>{Object.entries(LOGISTICS_STATUS).filter(([k]) => !k.startsWith("RECIBIDO")).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="label">Transporte</label><input className="input" value={v.carrier ?? ""} onChange={(e) => set("carrier", e.target.value)} /></div>
        <div className="sm:col-span-2"><label className="label">Dirección de retiro</label><input className="input" value={v.address ?? ""} onChange={(e) => set("address", e.target.value)} /></div>
        <div><label className="label">Fecha programada</label><input type="date" className="input" value={v.scheduledDate ?? ""} onChange={(e) => set("scheduledDate", e.target.value)} /></div>
        <div><label className="label">Contacto</label><input className="input" value={v.contactName ?? ""} onChange={(e) => set("contactName", e.target.value)} /></div>
        <div><label className="label">Teléfono</label><input className="input" value={v.contactPhone ?? ""} onChange={(e) => set("contactPhone", e.target.value)} /></div>
        <div><label className="label">Fecha de retiro</label><input type="date" className="input" value={v.pickedUpAt ?? ""} onChange={(e) => set("pickedUpAt", e.target.value)} /></div>
        {items.length > 0 && <div className="sm:col-span-3"><label className="label">Cantidades efectivamente retiradas</label><div className="grid gap-2 sm:grid-cols-3">{items.map((i) => (
          <div key={i.id} className="flex items-center gap-2 text-sm"><span className="w-24 truncate">{i.productCode}</span><input className="input w-24 text-right" type="number" min={0} value={picked[i.id] ?? ""} onChange={(e) => setPicked({ ...picked, [i.id]: e.target.value })} /><span className="text-xs text-gray-500">de {i.qtyToReturn}</span></div>))}</div></div>}
        <div className="sm:col-span-3"><label className="label">Incidencias / diferencias</label><input className="input" value={v.incidents ?? ""} onChange={(e) => set("incidents", e.target.value)} /></div>
        <div className="sm:col-span-3"><label className="label">Observaciones</label><input className="input" value={v.observations ?? ""} onChange={(e) => set("observations", e.target.value)} /></div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-secondary" disabled={pending} onClick={() => exec(() => logisticsAction(ticketId, data(), false) as Promise<R>, "Datos logísticos guardados.")}>Guardar seguimiento</button>
        <button className="btn-primary" disabled={pending} onClick={() => exec(() => logisticsAction(ticketId, data(), true) as Promise<R>, "Etapa logística completada.")}>Guardar y completar etapa</button>
      </div>
      <p className="hint">Para completar la etapa, el retiro debe figurar como realizado o en tránsito (o indicar que no requiere retiro).</p>
      <Msg />
    </div>
  );
}

export function ReceptionForm({ ticketId, items, warehouses, suggested }: { ticketId: string; items: { id: string; productCode: string; description: string | null; expected: string }[]; warehouses: { code: string; name: string }[]; suggested?: string | null }) {
  const { pending, exec, Msg } = useAct();
  const [movement, setMovement] = useState(true);
  const [wh, setWh] = useState(suggested?.slice(0, 2) ?? "01");
  const [q, setQ] = useState<Record<string, string>>(Object.fromEntries(items.map((i) => [i.id, String(Number(i.expected))])));
  const partial = movement && items.some((i) => Number(q[i.id] || 0) < Number(i.expected));
  return (
    <form className="rounded-xl border-2 border-brand-200 bg-white p-4" onSubmit={(e) => {
      e.preventDefault();
      if (partial && !confirm("La recepción es PARCIAL: se generará una revisión y no se habilitará automáticamente la emisión total. ¿Confirmar?")) return;
      const fd = new FormData(e.currentTarget); fd.set("ticketId", ticketId);
      fd.set("payload", JSON.stringify({ hasStockMovement: movement, warehouseCode: movement ? wh : undefined, notes: fd.get("notes"), items: movement ? items.map((i) => ({ ticketItemId: i.id, qtyReceived: Number(q[i.id] || 0) })) : [] }));
      exec(() => receptionAction(fd) as Promise<R>, "Recepción confirmada.");
    }}>
      <div className="mb-3 text-sm font-semibold text-brand-800">Confirmar recepción de mercadería</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">¿Existe movimiento físico de stock?</label><select className="input" value={movement ? "1" : "0"} onChange={(e) => setMovement(e.target.value === "1")}><option value="1">Sí, ingresó mercadería</option><option value="0">No hay movimiento físico</option></select></div>
        {movement && <div><label className="label">Almacén de ingreso {suggested && <span className="font-normal text-gray-500">(sugerido: {suggested})</span>}</label><select className="input" value={wh} onChange={(e) => setWh(e.target.value)}>{warehouses.map((w) => <option key={w.code} value={w.code}>{w.code} — {w.name}</option>)}</select></div>}
      </div>
      {movement && items.length > 0 && <table className="table mt-3"><thead><tr><th>Artículo</th><th className="text-right">Esperado</th><th className="text-right">Recibido</th></tr></thead><tbody>{items.map((i) => (
        <tr key={i.id}><td>{i.productCode} <span className="text-xs text-gray-500">{i.description}</span></td><td className="text-right">{Number(i.expected)}</td>
          <td className="text-right"><input type="number" min={0} step="any" className="input ml-auto w-24 text-right" value={q[i.id]} onChange={(e) => setQ({ ...q, [i.id]: e.target.value })} /></td></tr>))}</tbody></table>}
      {partial && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-800">Recepción parcial detectada: se informará la diferencia y se requerirá revisión.</p>}
      <div className="mt-3"><label className="label">Observaciones / diferencias</label><input name="notes" className="input" /></div>
      <div className="mt-2"><label className="label">Evidencia de recepción</label><input type="file" name="files" multiple className="text-sm" /></div>
      <button className="btn-primary mt-3" disabled={pending}>Confirmar recepción</button>
      <Msg />
    </form>
  );
}

export function BillingForm({ ticketId, companies, defaults, blockers }: { ticketId: string; companies: { id: string; code: string }[]; defaults: { companyId: string; amount: string; currency: string; reference: string }; blockers: string[] }) {
  const { pending, exec, Msg } = useAct();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  return (
    <form className="rounded-xl border-2 border-brand-200 bg-white p-4" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const payload = Object.fromEntries(["companyId", "docType", "letter", "pointOfSale", "number", "issueDate", "amount", "currency", "referenceDocument", "sapDocEntry", "notes"].map((k) => [k, f.get(k)]));
      const fd = new FormData(); fd.set("ticketId", ticketId); fd.set("payload", JSON.stringify({ ...payload, isFinal: f.get("isFinal") === "1" }));
      const pdf = f.get("pdf") as File; if (pdf?.size) fd.set("pdf", pdf);
      exec(() => billingAction(fd) as Promise<R>, "Nota de crédito registrada.");
    }}>
      <div className="mb-1 text-sm font-semibold text-brand-800">Registrar NC emitida en SAP</div>
      <p className="mb-3 text-xs text-gray-600">En esta versión la emisión se realiza manualmente en SAP Business One; aquí se registran sus datos.</p>
      {blockers.length > 0 && <div className="mb-3 rounded bg-red-50 p-3 text-sm text-red-700"><b>Bloqueada:</b><ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul></div>}
      <div className="grid gap-3 sm:grid-cols-4">
        <div><label className="label">Sociedad emisora</label><select name="companyId" className="input" defaultValue={defaults.companyId}>{companies.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></div>
        <div><label className="label">Tipo</label><select name="docType" className="input"><option value="NC">NC</option><option value="NCE">NC FCE (MiPyME)</option></select></div>
        <div><label className="label">Letra</label><select name="letter" className="input"><option>A</option><option>B</option><option>C</option><option>E</option><option>M</option></select></div>
        <div><label className="label">Punto de venta</label><input name="pointOfSale" type="number" min={1} required className="input" defaultValue={2} /></div>
        <div><label className="label">Número de NC</label><input name="number" type="number" min={1} required className="input" /></div>
        <div><label className="label">Fecha de emisión</label><input name="issueDate" type="date" required className="input" defaultValue={today} /></div>
        <div><label className="label">Importe final</label><input name="amount" type="number" min={0.01} step="0.01" required className="input" defaultValue={defaults.amount} /></div>
        <div><label className="label">Moneda</label><select name="currency" className="input" defaultValue={defaults.currency}><option>ARS</option><option>USD</option></select></div>
        <div className="sm:col-span-2"><label className="label">Documento de referencia</label><input name="referenceDocument" className="input" defaultValue={defaults.reference} /></div>
        <div><label className="label">ID interno SAP (DocEntry)</label><input name="sapDocEntry" type="number" className="input" /></div>
        <div><label className="label">PDF del comprobante</label><input name="pdf" type="file" accept=".pdf" className="text-xs" /></div>
        <div className="sm:col-span-4"><label className="label">Observaciones</label><input name="notes" className="input" /></div>
        <div className="sm:col-span-4"><label className="label">¿Es la última NC de esta solicitud?</label>
          <select name="isFinal" className="input max-w-md"><option value="1">Sí — finalizar etapa de facturación</option><option value="0">No — se emitirán más NC (otra sociedad o emisión separada autorizada)</option></select></div>
      </div>
      <button className="btn-primary mt-3" disabled={pending || blockers.length > 0}>Registrar NC</button>
      <Msg />
    </form>
  );
}

export function RebillForm({ ticketId }: { ticketId: string }) {
  const { pending, exec, Msg } = useAct();
  const [doc, setDoc] = useState(""); const [date, setDate] = useState("");
  return (
    <div className="rounded-xl border-2 border-brand-200 bg-white p-4">
      <div className="mb-3 text-sm font-semibold text-brand-800">Registrar refacturación (rechazo de FCE)</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Comprobante de refacturación</label><input className="input" value={doc} onChange={(e) => setDoc(e.target.value)} placeholder="FC A 0002-00061001" /></div>
        <div><label className="label">Fecha</label><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      </div>
      <button className="btn-primary mt-3" disabled={pending} onClick={() => exec(() => rebillAction(ticketId, doc, date) as Promise<R>, "Refacturación registrada.")}>Registrar y cerrar</button>
      <Msg />
    </div>
  );
}
