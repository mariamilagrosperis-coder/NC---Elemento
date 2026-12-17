"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { qualityAction, correctiveAction, correctiveStatusAction } from "@/app/actions/operations";
import { QUALITY_STATUS } from "@/lib/constants";

type QC = { id: string; status: string; defectType: string | null; analysisDepartment: string | null; rootCause: string | null; investigationResult: string | null; batch: string | null; responsibleId: string | null; effectivenessVerified: boolean | null; effectivenessNotes: string | null };
export function QualityForm({ qc, users }: { qc: QC; users: { id: string; name: string }[] }) {
  const router = useRouter(); const [pending, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null);
  const [v, setV] = useState(qc); const closed = qc.status === "CERRADO";
  const set = (k: keyof QC, val: unknown) => setV({ ...v, [k]: val });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label">Estado</label><select disabled={closed} className="input" value={v.status} onChange={(e) => set("status", e.target.value)}>{Object.entries(QUALITY_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="label">Responsable del análisis</label><select disabled={closed} className="input" value={v.responsibleId ?? ""} onChange={(e) => set("responsibleId", e.target.value)}><option value="">—</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div><label className="label">Tipo de falla</label><input disabled={closed} className="input" value={v.defectType ?? ""} onChange={(e) => set("defectType", e.target.value)} placeholder="Agujeros, manchas, humedad…" /></div>
        <div><label className="label">Sector responsable del análisis</label><input disabled={closed} className="input" value={v.analysisDepartment ?? ""} onChange={(e) => set("analysisDepartment", e.target.value)} /></div>
        <div><label className="label">Lote</label><input disabled={closed} className="input" value={v.batch ?? ""} onChange={(e) => set("batch", e.target.value)} /></div>
        <div className="sm:col-span-2"><label className="label">Causa raíz</label><textarea disabled={closed} className="input" value={v.rootCause ?? ""} onChange={(e) => set("rootCause", e.target.value)} /></div>
        <div className="sm:col-span-2"><label className="label">Resultado de la investigación</label><textarea disabled={closed} className="input" value={v.investigationResult ?? ""} onChange={(e) => set("investigationResult", e.target.value)} /></div>
        <div><label className="label">Verificación de efectividad</label><select disabled={closed} className="input" value={v.effectivenessVerified == null ? "" : v.effectivenessVerified ? "1" : "0"} onChange={(e) => set("effectivenessVerified", e.target.value === "" ? null : e.target.value === "1")}><option value="">Pendiente</option><option value="1">Efectiva</option><option value="0">No efectiva</option></select></div>
        <div><label className="label">Notas de verificación</label><input disabled={closed} className="input" value={v.effectivenessNotes ?? ""} onChange={(e) => set("effectivenessNotes", e.target.value)} /></div>
      </div>
      {!closed && <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
        const { id, ...data } = v; const r = await qualityAction(id, { ...data, effectivenessVerified: data.effectivenessVerified ?? undefined, responsibleId: data.responsibleId ?? "" });
        setMsg(r.ok ? "Caso actualizado." : r.error); if (r.ok) router.refresh(); })}>Guardar</button>}
      {msg && <p className="text-sm text-gray-700">{msg}</p>}
    </div>
  );
}
export function CorrectiveActions({ caseId, actions, users, closed }: { caseId: string; actions: { id: string; type: string; description: string; department: string | null; responsible: string; dueDate: string | null; status: string }[]; users: { id: string; name: string }[]; closed: boolean }) {
  const router = useRouter(); const [pending, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null);
  return (
    <div>
      <table className="table"><thead><tr><th>Tipo</th><th>Acción</th><th>Sector</th><th>Responsable</th><th>Fecha comprometida</th><th>Estado</th></tr></thead>
        <tbody>{actions.map((a) => <tr key={a.id}><td>{a.type}</td><td>{a.description}</td><td>{a.department ?? "—"}</td><td>{a.responsible}</td><td>{a.dueDate ?? "—"}</td>
          <td>{closed ? a.status : <select className="input w-auto text-xs" value={a.status} onChange={(e) => start(async () => { const r = await correctiveStatusAction(caseId, a.id, e.target.value); setMsg(r.ok ? null : r.error); router.refresh(); })}>
            {["PENDIENTE", "EN_CURSO", "CUMPLIDA", ...(a.status === "VENCIDA" ? ["VENCIDA"] : [])].map((x) => <option key={x}>{x}</option>)}</select>}</td></tr>)}
          {!actions.length && <tr><td colSpan={6} className="text-center text-gray-500">Sin acciones registradas.</td></tr>}</tbody></table>
      {!closed && <form className="mt-4 grid gap-2 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget;
        start(async () => { const r = await correctiveAction(caseId, Object.fromEntries(f)); setMsg(r.ok ? "Acción agregada." : r.error); if (r.ok) { form.reset(); router.refresh(); } }); }}>
        <select name="type" className="input"><option value="CORRECTIVA">Correctiva</option><option value="PREVENTIVA">Preventiva</option></select>
        <input name="description" required minLength={5} className="input sm:col-span-2" placeholder="Descripción de la acción" />
        <input name="department" className="input" placeholder="Sector (Calidad, Producción, Compras…)" />
        <select name="responsibleId" className="input"><option value="">Responsable</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <input name="dueDate" type="date" className="input" />
        <button className="btn-secondary sm:col-span-6" disabled={pending}>+ Agregar acción</button>
      </form>}
      {msg && <p className="mt-2 text-sm text-gray-700">{msg}</p>}
    </div>
  );
}
