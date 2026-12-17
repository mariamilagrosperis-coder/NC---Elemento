"use client";
import "@xyflow/react/dist/style.css";
import { useCallback, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ReactFlow, Background, Controls, MarkerType, type Node, type Edge, type Connection, type NodeChange, applyNodeChanges } from "@xyflow/react";
import { STAGE_TYPES, type StageDef, type TransitionDef, type WorkflowDef, type StageType, type Outcome } from "@/server/workflow/types";
import { validateDefinition, simulate, stageOutcomes } from "@/server/workflow/definition";
import { wfDraftAction, wfSaveAction, wfPublishAction, wfDuplicateAction } from "@/app/actions/admin";

type Version = { id: string; version: number; status: string; definition: WorkflowDef; notes: string | null };
const COLORS: Partial<Record<StageType, string>> = {
  INICIO: "#e5e7eb", APROBACION: "#fde2e2", VALIDACION: "#fef3c7", LOGISTICA: "#dbeafe", RECEPCION: "#e0e7ff", FACTURACION: "#d1fae5",
  REFACTURACION: "#ccfbf1", CONDICION: "#f3e8ff", CALIDAD: "#fce7f3", CIERRE: "#d1d5db", TAREA_MANUAL: "#fff7ed", NOTIFICACION: "#f1f5f9", INTEGRACION: "#ecfeff",
};
const OUTCOME_LABEL: Record<string, string> = { APROBADA: "aprobada", RECHAZADA: "rechazada", VALIDADA: "validada", COMPLETADA: "completada", RECEPCION_TOTAL: "recepción total", RECEPCION_PARCIAL: "recepción parcial", NC_EMITIDA: "NC emitida", AUTO: "auto" };

function autoLayout(def: WorkflowDef) {
  const level = new Map<string, number>([[def.start, 0]]);
  for (let i = 0; i < def.stages.length + 2; i++) for (const t of def.transitions) {
    const l = level.get(t.from); if (l !== undefined && (level.get(t.to) ?? -1) < l + 1 && t.to !== def.start && (level.get(t.to) ?? 0) <= def.stages.length) level.set(t.to, Math.min(l + 1, def.stages.length));
  }
  const perLevel = new Map<number, number>();
  // Las ramas alternativas (condiciones, recepción parcial, rechazos) se desplazan a la derecha para que se lean.
  const branch = new Set(def.transitions.filter((t) => t.when || t.on === "RECEPCION_PARCIAL" || t.on === "RECHAZADA").map((t) => t.to));
  return Object.fromEntries(def.stages.map((s) => {
    const l = level.get(s.key) ?? def.stages.length; const idx = perLevel.get(l) ?? 0; perLevel.set(l, idx + 1);
    return [s.key, s.position ?? { x: idx * 250 + (branch.has(s.key) ? 280 : 0), y: l * 110 }];
  }));
}

export function WorkflowEditor({ workflowId, versions, responsibles, operationalStatuses, canPublish, canDesign }: {
  workflowId: string; versions: Version[]; responsibles: { key: string; label: string }[]; operationalStatuses: Record<string, string>; canPublish: boolean; canDesign: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const initial = versions.find((v) => v.status === "BORRADOR") ?? versions.find((v) => v.status === "PUBLICADA") ?? versions[0];
  const [versionId, setVersionId] = useState(initial.id);
  const current = versions.find((v) => v.id === versionId)!;
  const [def, setDef] = useState<WorkflowDef>(() => structuredClone(current.definition));
  const [sel, setSel] = useState<{ kind: "node"; key: string } | { kind: "edge"; idx: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [json, setJson] = useState<string | null>(null);
  const [sim, setSim] = useState({ withdrawal: false, requiresLogistics: false, receptionPartial: false, rejectAt: "" });
  const editable = canDesign && current.status === "BORRADOR";
  const positions = useMemo(() => autoLayout(def), [def]);
  const errors = useMemo(() => validateDefinition(def), [def]);

  const switchVersion = (id: string) => { setVersionId(id); setDef(structuredClone(versions.find((v) => v.id === id)!.definition)); setSel(null); setJson(null); };
  const nodes: Node[] = def.stages.map((s) => ({
    id: s.key, position: positions[s.key], draggable: editable,
    data: { label: <div className="text-left"><div className="text-[10px] uppercase tracking-wide text-gray-500">{STAGE_TYPES[s.type]?.label}</div><div className="text-xs font-semibold">{s.name}</div>
      {s.responsibleKey && <div className="text-[10px] text-gray-600">{responsibles.find((r) => r.key === s.responsibleKey)?.label ?? s.responsibleKey}</div>}{s.slaHours ? <div className="text-[10px] text-gray-500">SLA {s.slaHours} h háb.</div> : null}</div> },
    style: { background: COLORS[s.type] ?? "#fff", border: sel?.kind === "node" && sel.key === s.key ? "2px solid #C1121F" : def.start === s.key ? "2px solid #374151" : "1px solid #d1d5db", borderRadius: 10, width: 200, padding: 8 },
  }));
  const edges: Edge[] = def.transitions.map((t, i) => ({
    id: `e${i}`, source: t.from, target: t.to, label: `${OUTCOME_LABEL[t.on] ?? t.on}${t.when ? " · si…" : ""}${t.label ? ` (${t.label})` : ""}`,
    markerEnd: { type: MarkerType.ArrowClosed }, style: { stroke: sel?.kind === "edge" && sel.idx === i ? "#C1121F" : t.on === "RECHAZADA" ? "#dc2626" : "#6b7280", strokeWidth: 1.5 },
    labelStyle: { fontSize: 10 }, animated: !!t.when,
  }));

  const onNodesChange = useCallback((ch: NodeChange[]) => {
    if (!editable) return;
    const moved = applyNodeChanges(ch, nodes);
    setDef((d) => ({ ...d, stages: d.stages.map((s) => { const n = moved.find((m) => m.id === s.key); return n ? { ...s, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) } } : s; }) }));
  }, [editable, nodes]);
  const onConnect = useCallback((c: Connection) => {
    if (!editable || !c.source || !c.target) return;
    const src = def.stages.find((s) => s.key === c.source)!;
    const on = stageOutcomes(src)[0] ?? "COMPLETADA";
    setDef((d) => ({ ...d, transitions: [...d.transitions, { from: c.source!, to: c.target!, on }] }));
    setSel({ kind: "edge", idx: def.transitions.length });
  }, [editable, def]);

  const updStage = (key: string, patch: Partial<StageDef>) => setDef((d) => ({ ...d, stages: d.stages.map((s) => (s.key === key ? { ...s, ...patch } : s)) }));
  const updEdge = (idx: number, patch: Partial<TransitionDef>) => setDef((d) => ({ ...d, transitions: d.transitions.map((t, i) => (i === idx ? { ...t, ...patch } : t)) }));
  const addStage = (type: StageType) => {
    let n = 1; while (def.stages.some((s) => s.key === `${type}_${n}`)) n++;
    const key = `${type}_${n}`;
    setDef((d) => ({ ...d, stages: [...d.stages, { key, name: STAGE_TYPES[type].label, type, position: { x: 520, y: 40 + d.stages.length * 30 } }] }));
    setSel({ kind: "node", key });
  };
  const act = (fn: () => Promise<{ ok: boolean; error?: string; data?: any }>, ok: string, after?: (d: any) => void) => start(async () => {
    const r = await fn(); setMsg({ ok: r.ok, t: r.ok ? ok : r.error ?? "Error" }); if (r.ok) { after?.(r.data); router.refresh(); }
  });

  const simSteps = useMemo(() => {
    if (errors.length) return [];
    const ov: Record<string, Outcome> = {}; if (sim.rejectAt) ov[sim.rejectAt] = "RECHAZADA";
    try { return simulate(def, { withdrawal: sim.withdrawal, requiresLogistics: sim.requiresLogistics, receptionPartial: sim.receptionPartial, scope: "TOTAL", priority: "MEDIA", estimatedAmount: 0, reasonCode: "", companyCode: "STS" }, ov); } catch { return []; }
  }, [def, sim, errors.length]);

  const selNode = sel?.kind === "node" ? def.stages.find((s) => s.key === sel.key) : undefined;
  const selEdge = sel?.kind === "edge" ? def.transitions[sel.idx] : undefined;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <select className="input w-auto" value={versionId} onChange={(e) => switchVersion(e.target.value)}>
          {versions.map((v) => <option key={v.id} value={v.id}>v{v.version} — {v.status === "PUBLICADA" ? "Publicada" : v.status === "BORRADOR" ? "Borrador" : "Archivada"}</option>)}</select>
        {!editable && canDesign && <button className="btn-secondary" disabled={pending} onClick={() => act(() => wfDraftAction(workflowId), "Borrador creado a partir de la última versión.", (v) => v?.id && setTimeout(() => router.refresh(), 0))}>Crear borrador para editar</button>}
        {editable && <>
          <select className="input w-auto" value="" onChange={(e) => e.target.value && addStage(e.target.value as StageType)}><option value="">+ Agregar nodo…</option>{Object.entries(STAGE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
          <button className="btn-secondary" disabled={pending} onClick={() => act(() => wfSaveAction(current.id, def), "Borrador guardado.")}>Guardar borrador</button>
          {canPublish && <button className="btn-primary" disabled={pending || errors.length > 0} onClick={() => confirm("¿Publicar esta versión? Las solicitudes nuevas usarán este circuito; las que están en curso conservan su versión.") && act(async () => { const s = await wfSaveAction(current.id, def); return s.ok ? wfPublishAction(current.id) : s; }, "Versión publicada.")}>Publicar versión</button>}
        </>}
        {canDesign && <button className="btn-ghost" disabled={pending} onClick={() => { const code = prompt("Código del nuevo circuito (MAYÚSCULAS_Y_GUIONES):"); const name = code && prompt("Nombre del nuevo circuito:"); if (code && name) act(() => wfDuplicateAction(workflowId, code, name), "Circuito duplicado (en borrador)."); }}>Duplicar circuito</button>}
        <button className="btn-ghost" onClick={() => setJson(json === null ? JSON.stringify(def, null, 2) : null)}>{json === null ? "Ver JSON" : "Cerrar JSON"}</button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.t}</span>}
      </div>
      {!editable && <p className="text-xs text-gray-500">Las versiones publicadas y archivadas son de solo lectura. Para modificar el circuito, cree un borrador.</p>}

      <div className="grid gap-4 xl:grid-cols-4">
        <div className="card h-[620px] overflow-hidden xl:col-span-3">
          <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onConnect={onConnect} nodesConnectable={editable} fitView
            onNodeClick={(_, n) => setSel({ kind: "node", key: n.id })} onEdgeClick={(_, e) => setSel({ kind: "edge", idx: Number(e.id.slice(1)) })} onPaneClick={() => setSel(null)}>
            <Background /><Controls showInteractive={false} />
          </ReactFlow>
        </div>
        <div className="space-y-4">
          <div className="card p-4">
            {selNode ? (
              <div className="space-y-2">
                <div className="text-sm font-semibold">Nodo: {selNode.key}</div>
                <div><label className="label">Nombre</label><input disabled={!editable} className="input" value={selNode.name} onChange={(e) => updStage(selNode.key, { name: e.target.value })} /></div>
                <div><label className="label">Tipo</label><select disabled={!editable} className="input" value={selNode.type} onChange={(e) => updStage(selNode.key, { type: e.target.value as StageType })}>{Object.entries(STAGE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
                {!STAGE_TYPES[selNode.type].auto && <>
                  <div><label className="label">Responsable</label><select disabled={!editable} className="input" value={selNode.responsibleKey ?? ""} onChange={(e) => updStage(selNode.key, { responsibleKey: e.target.value || undefined })}><option value="">—</option>{responsibles.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></div>
                  <div><label className="label">Asignación dinámica</label><select disabled={!editable} className="input" value={selNode.assignTo ?? ""} onChange={(e) => updStage(selNode.key, { assignTo: (e.target.value || undefined) as StageDef["assignTo"] })}><option value="">—</option><option value="SOLICITANTE">Solicitante</option><option value="VENDEDOR">Vendedor del cliente</option><option value="ANALISTA">Analista del cliente</option></select></div>
                  <div><label className="label">Estado operativo</label><select disabled={!editable} className="input" value={selNode.operationalStatus ?? ""} onChange={(e) => updStage(selNode.key, { operationalStatus: e.target.value || undefined })}><option value="">—</option>{Object.entries(operationalStatuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                  <div><label className="label">Plazo máximo (horas hábiles)</label><input disabled={!editable} type="number" min={1} className="input" value={selNode.slaHours ?? ""} onChange={(e) => updStage(selNode.key, { slaHours: e.target.value ? Number(e.target.value) : undefined })} /></div>
                  <label className="flex items-center gap-2 text-sm"><input disabled={!editable} type="checkbox" checked={selNode.allowInfoRequest !== false} onChange={(e) => updStage(selNode.key, { allowInfoRequest: e.target.checked })} /> Permite solicitar información</label>
                  {selNode.type === "APROBACION" && <label className="flex items-center gap-2 text-sm"><input disabled={!editable} type="checkbox" checked={!!selNode.reapproveOnChange} onChange={(e) => updStage(selNode.key, { reapproveOnChange: e.target.checked })} /> Repetir si cambian datos relevantes</label>}
                  <div><label className="label">Ayuda para el responsable</label><textarea disabled={!editable} className="input" value={selNode.help ?? ""} onChange={(e) => updStage(selNode.key, { help: e.target.value || undefined })} /></div>
                </>}
                {editable && <div className="flex gap-2 pt-2"><button className="btn-secondary btn-sm" onClick={() => setDef({ ...def, start: selNode.key })}>Marcar como inicio</button>
                  <button className="btn-danger btn-sm" onClick={() => { setDef({ ...def, stages: def.stages.filter((s) => s.key !== selNode.key), transitions: def.transitions.filter((t) => t.from !== selNode.key && t.to !== selNode.key) }); setSel(null); }}>Eliminar nodo</button></div>}
                {editable && <p className="hint">Para crear una transición, arrastre desde el borde inferior de un nodo hacia otro.</p>}
              </div>
            ) : selEdge && sel?.kind === "edge" ? (
              <div className="space-y-2">
                <div className="text-sm font-semibold">Transición {selEdge.from} → {selEdge.to}</div>
                <div><label className="label">Se dispara con el resultado</label><select disabled={!editable} className="input" value={selEdge.on} onChange={(e) => updEdge(sel.idx, { on: e.target.value as Outcome })}>
                  {stageOutcomes(def.stages.find((s) => s.key === selEdge.from)!).concat(selEdge.on).filter((v, i, a) => a.indexOf(v) === i).map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o] ?? o}</option>)}</select></div>
                <div><label className="label">Condición (JSON, opcional)</label><textarea disabled={!editable} className="input font-mono text-xs" rows={4} defaultValue={selEdge.when ? JSON.stringify(selEdge.when) : ""} key={sel.idx}
                  onBlur={(e) => { try { updEdge(sel.idx, { when: e.target.value.trim() ? JSON.parse(e.target.value) : undefined }); setMsg(null); } catch { setMsg({ ok: false, t: "Condición: JSON inválido" }); } }} />
                  <p className="hint">Ej.: {`{"field":"requiresLogistics","op":"truthy"}`} · campos: withdrawal, requiresLogistics, scope, priority, estimatedAmount, reasonCode, companyCode.</p></div>
                <div><label className="label">Etiqueta</label><input disabled={!editable} className="input" value={selEdge.label ?? ""} onChange={(e) => updEdge(sel.idx, { label: e.target.value || undefined })} /></div>
                {editable && <button className="btn-danger btn-sm" onClick={() => { setDef({ ...def, transitions: def.transitions.filter((_, i) => i !== sel.idx) }); setSel(null); }}>Eliminar transición</button>}
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                <div className="font-semibold">Condiciones para emitir la NC</div>
                <label className="flex items-center gap-2"><input disabled={!editable} type="checkbox" checked={def.billingRequires?.approvals !== false} onChange={(e) => setDef({ ...def, billingRequires: { ...def.billingRequires, approvals: e.target.checked } })} /> Exige aprobaciones vigentes</label>
                <label className="flex items-center gap-2"><input disabled={!editable} type="checkbox" checked={!!def.billingRequires?.reception} onChange={(e) => setDef({ ...def, billingRequires: { ...def.billingRequires, reception: e.target.checked } })} /> Exige recepción de mercadería</label>
                <p className="hint">Seleccione un nodo o una transición para editarlos.</p>
              </div>
            )}
          </div>
          <div className={`card p-4 text-sm ${errors.length ? "border-red-200" : "border-emerald-200"}`}>
            <div className="font-semibold">{errors.length ? `Validación: ${errors.length} error(es)` : "Validación: circuito correcto ✓"}</div>
            {errors.length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-red-700">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </div>
          <div className="card p-4 text-sm">
            <div className="mb-2 font-semibold">Simulación</div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={sim.withdrawal} onChange={(e) => setSim({ ...sim, withdrawal: e.target.checked })} /> Retiro de mercadería</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={sim.requiresLogistics} onChange={(e) => setSim({ ...sim, requiresLogistics: e.target.checked })} /> Requiere logística / movimiento</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={sim.receptionPartial} onChange={(e) => setSim({ ...sim, receptionPartial: e.target.checked })} /> Recepción parcial</label>
            <select className="input mt-2" value={sim.rejectAt} onChange={(e) => setSim({ ...sim, rejectAt: e.target.value })}><option value="">Sin rechazos</option>{def.stages.filter((s) => s.type === "APROBACION" || s.type === "VALIDACION").map((s) => <option key={s.key} value={s.key}>Rechazar en: {s.name}</option>)}</select>
            <ol className="mt-3 space-y-1 text-xs">{simSteps.map((s, i) => <li key={i}>{i + 1}. <b>{s.stage.name}</b> {s.outcome && s.outcome !== "AUTO" ? `→ ${OUTCOME_LABEL[s.outcome]}` : ""}</li>)}
              {sim.rejectAt && simSteps.at(-1)?.outcome === "RECHAZADA" && <li className="text-red-700">Rechazo definitivo: la solicitud queda para cancelación del solicitante.</li>}</ol>
          </div>
        </div>
      </div>
      {json !== null && (
        <div className="card p-4"><textarea className="input h-80 font-mono text-xs" value={json} onChange={(e) => setJson(e.target.value)} readOnly={!editable} />
          {editable && <button className="btn-secondary mt-2" onClick={() => { try { setDef(JSON.parse(json)); setMsg({ ok: true, t: "JSON aplicado (recuerde guardar)." }); } catch { setMsg({ ok: false, t: "JSON inválido" }); } }}>Aplicar JSON</button>}</div>)}
    </div>
  );
}
