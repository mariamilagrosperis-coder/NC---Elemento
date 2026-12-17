"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  saveUserAction, userStatusAction, toggleRolePermissionAction, createRoleAction, saveConfigAction, holidayAction, settingAction,
  delegationAction, importAction, type ConfigKind,
} from "@/app/actions/admin";

type Res = { ok: boolean; error?: string; data?: any };
function useRun() {
  const router = useRouter(); const [pending, start] = useTransition(); const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const exec = (fn: () => Promise<Res>, ok = "Guardado.", after?: (d: any) => void) => start(async () => {
    const r = await fn(); setMsg({ ok: r.ok, t: r.ok ? ok : r.error ?? "Error" }); if (r.ok) { after?.(r.data); router.refresh(); }
  });
  const Msg = () => (msg ? <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`} role="status">{msg.t}</p> : null);
  return { pending, exec, Msg, setMsg };
}

/* ───── Usuarios ───── */
type U = { id: string; username: string; email: string; firstName: string; lastName: string; departmentId: string | null; position: string | null; managerId: string | null; roles: string[]; isActive: boolean; isLocked: boolean; lastLoginAt: string | null; isDemo: boolean };
export function UsersAdmin({ users, roles, departments }: { users: U[]; roles: { code: string; name: string }[]; departments: { id: string; name: string }[] }) {
  const [edit, setEdit] = useState<Partial<U> | null>(null);
  const [q, setQ] = useState("");
  const { pending, exec, Msg } = useRun();
  const [temp, setTemp] = useState<string | null>(null);
  const list = users.filter((u) => `${u.username} ${u.firstName} ${u.lastName} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2"><input className="input max-w-xs" placeholder="Buscar usuario" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-primary" onClick={() => setEdit({ roles: [] })}>+ Nuevo usuario</button></div>
      {temp && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Contraseña temporal generada: <code className="font-bold">{temp}</code>. También se envió por correo. Se pedirá cambiarla al ingresar. <button className="ml-2 text-xs underline" onClick={() => setTemp(null)}>Ocultar</button></div>}
      {edit && (
        <form className="card grid gap-3 p-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); exec(() => saveUserAction(edit.id ?? null, edit) as Promise<Res>, "Usuario guardado.", (d) => { if (d?.tempPassword) setTemp(d.tempPassword); setEdit(null); }); }}>
          <div><label className="label">Usuario</label><input className="input" required value={edit.username ?? ""} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></div>
          <div><label className="label">Correo corporativo</label><input className="input" type="email" required value={edit.email ?? ""} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></div>
          <div><label className="label">Cargo</label><input className="input" value={edit.position ?? ""} onChange={(e) => setEdit({ ...edit, position: e.target.value })} /></div>
          <div><label className="label">Nombre</label><input className="input" required value={edit.firstName ?? ""} onChange={(e) => setEdit({ ...edit, firstName: e.target.value })} /></div>
          <div><label className="label">Apellido</label><input className="input" required value={edit.lastName ?? ""} onChange={(e) => setEdit({ ...edit, lastName: e.target.value })} /></div>
          <div><label className="label">Sector</label><select className="input" value={edit.departmentId ?? ""} onChange={(e) => setEdit({ ...edit, departmentId: e.target.value })}><option value="">—</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          <div><label className="label">Superior / responsable</label><select className="input" value={edit.managerId ?? ""} onChange={(e) => setEdit({ ...edit, managerId: e.target.value })}><option value="">—</option>{users.filter((x) => x.id !== edit.id).map((x) => <option key={x.id} value={x.id}>{x.firstName} {x.lastName}</option>)}</select></div>
          <div className="sm:col-span-3"><label className="label">Roles (puede asignar varios)</label><div className="flex flex-wrap gap-3">{roles.map((r) => (
            <label key={r.code} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={edit.roles?.includes(r.code) ?? false} onChange={(e) => setEdit({ ...edit, roles: e.target.checked ? [...(edit.roles ?? []), r.code] : (edit.roles ?? []).filter((x) => x !== r.code) })} />{r.name}</label>))}</div></div>
          <div className="flex gap-2 sm:col-span-3"><button className="btn-primary" disabled={pending}>Guardar</button><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancelar</button><Msg /></div>
        </form>)}
      {!edit && <Msg />}
      <div className="card overflow-x-auto"><table className="table"><thead><tr><th>Usuario</th><th>Nombre</th><th>Sector</th><th>Roles</th><th>Estado</th><th>Último acceso</th><th></th></tr></thead>
        <tbody>{list.map((u) => (
          <tr key={u.id}><td className="font-medium">{u.username}{u.isDemo && <span className="badge ml-1 bg-amber-50 text-amber-700">demo</span>}<div className="text-xs text-gray-500">{u.email}</div></td><td>{u.firstName} {u.lastName}<div className="text-xs text-gray-500">{u.position}</div></td>
            <td className="text-xs">{departments.find((d) => d.id === u.departmentId)?.name ?? "—"}</td><td className="text-xs">{u.roles.map((r) => roles.find((x) => x.code === r)?.name ?? r).join(", ")}</td>
            <td>{!u.isActive ? <span className="badge bg-gray-200 text-gray-600">Inactivo</span> : u.isLocked ? <span className="badge bg-red-50 text-red-700">Bloqueado</span> : <span className="badge bg-emerald-50 text-emerald-700">Activo</span>}</td>
            <td className="text-xs">{u.lastLoginAt ?? "—"}</td>
            <td className="whitespace-nowrap text-right">
              <button className="btn-ghost btn-sm" onClick={() => setEdit(u)}>Editar</button>
              <button className="btn-ghost btn-sm" onClick={() => exec(() => userStatusAction(u.id, u.isActive ? "desactivar" : "activar") as Promise<Res>)}>{u.isActive ? "Dar de baja" : "Reactivar"}</button>
              <button className="btn-ghost btn-sm" onClick={() => exec(() => userStatusAction(u.id, u.isLocked ? "desbloquear" : "bloquear") as Promise<Res>)}>{u.isLocked ? "Desbloquear" : "Bloquear"}</button>
              <button className="btn-ghost btn-sm" onClick={() => confirm("¿Generar una nueva contraseña temporal?") && exec(() => userStatusAction(u.id, "reset") as Promise<Res>, "Contraseña restablecida.", (d) => setTemp(d?.tempPassword))}>Restablecer clave</button>
            </td></tr>))}</tbody></table></div>
    </div>
  );
}

/* ───── Roles y permisos ───── */
export function RoleMatrix({ roles, permissions, matrix }: { roles: { id: string; code: string; name: string }[]; permissions: { id: string; code: string; module: string; description: string }[]; matrix: string[] }) {
  const { pending, exec, Msg } = useRun();
  const [code, setCode] = useState(""); const [name, setName] = useState("");
  const set = new Set(matrix);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2"><div><label className="label">Nuevo rol (código)</label><input className="input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="COMPRAS" /></div>
        <div><label className="label">Nombre</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <button className="btn-secondary" disabled={pending} onClick={() => exec(() => createRoleAction(code, name) as Promise<Res>, "Rol creado.")}>Crear rol</button><Msg /></div>
      <div className="card overflow-x-auto"><table className="table text-xs"><thead><tr><th>Módulo / permiso</th>{roles.map((r) => <th key={r.id} className="!normal-case" title={r.code}>{r.name}</th>)}</tr></thead>
        <tbody>{permissions.map((p) => <tr key={p.id}><td><b>{p.module}</b> · {p.description}<div className="text-[10px] text-gray-400">{p.code}</div></td>
          {roles.map((r) => <td key={r.id} className="text-center"><input type="checkbox" disabled={pending} checked={set.has(`${r.id}:${p.id}`)} onChange={(e) => exec(() => toggleRolePermissionAction(r.id, p.id, e.target.checked) as Promise<Res>)} aria-label={`${r.name} ${p.code}`} /></td>)}</tr>)}</tbody></table></div>
    </div>
  );
}

/* ───── Tabla de configuración genérica ───── */
export type Field = { key: string; label: string; type?: "text" | "textarea" | "select" | "bool" | "number" | "json"; options?: { value: string; label: string }[]; width?: string };
export function ConfigTable({ kind, rows, fields, allowCreate }: { kind: ConfigKind; rows: Record<string, any>[]; fields: Field[]; allowCreate?: boolean }) {
  const [edit, setEdit] = useState<Record<string, any> | null>(null);
  const [jsonErr, setJsonErr] = useState<string | null>(null);
  const { pending, exec, Msg } = useRun();
  const show = (f: Field, v: any) => f.type === "bool" ? (v ? "Sí" : "No") : f.type === "select" ? f.options?.find((o) => o.value === v)?.label ?? (v ?? "—") : f.type === "json" ? JSON.stringify(v) : String(v ?? "—");
  const save = () => {
    const out: Record<string, any> = {};
    try { for (const f of fields) { const v = edit![f.key]; out[f.key] = f.type === "json" ? (typeof v === "string" ? JSON.parse(v || "[]") : v) : f.type === "number" ? Number(v) : v; } }
    catch { setJsonErr("Formato JSON inválido (ej.: [\"estimatedAmount\"])"); return; }
    setJsonErr(null);
    exec(() => saveConfigAction(kind, edit!.id ?? null, out) as Promise<Res>, "Guardado.", () => setEdit(null));
  };
  return (
    <div className="space-y-3">
      {allowCreate && !edit && <button className="btn-primary" onClick={() => setEdit({})}>+ Agregar</button>}
      {edit && (
        <div className="card grid gap-3 p-4 sm:grid-cols-2">
          {fields.map((f) => (
            <div key={f.key} className={f.type === "textarea" || f.type === "json" ? "sm:col-span-2" : ""}><label className="label">{f.label}</label>
              {f.type === "textarea" ? <textarea className="input" value={edit[f.key] ?? ""} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} />
                : f.type === "json" ? <input className="input font-mono text-xs" value={typeof edit[f.key] === "string" ? edit[f.key] : JSON.stringify(edit[f.key] ?? [])} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} />
                : f.type === "bool" ? <select className="input" value={edit[f.key] ? "1" : "0"} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value === "1" })}><option value="1">Sí</option><option value="0">No</option></select>
                : f.type === "select" ? <select className="input" value={edit[f.key] ?? ""} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })}><option value="">—</option>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                : <input className="input" type={f.type === "number" ? "number" : "text"} value={edit[f.key] ?? ""} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} />}
            </div>))}
          {jsonErr && <p className="err sm:col-span-2">{jsonErr}</p>}
          <div className="flex gap-2 sm:col-span-2"><button className="btn-primary" disabled={pending} onClick={save}>Guardar</button><button className="btn-ghost" onClick={() => setEdit(null)}>Cancelar</button><Msg /></div>
        </div>)}
      {!edit && <Msg />}
      <div className="card overflow-x-auto"><table className="table"><thead><tr>{rows[0]?.code !== undefined && <th>Código</th>}{fields.filter((f) => f.type !== "textarea").map((f) => <th key={f.key}>{f.label}</th>)}<th></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id ?? r.key}>{r.code !== undefined && <td className="font-medium">{r.code}</td>}
          {fields.filter((f) => f.type !== "textarea").map((f) => <td key={f.key} className={`text-xs ${f.width ?? ""}`}>{show(f, r[f.key])}</td>)}
          <td><button className="btn-ghost btn-sm" onClick={() => setEdit({ ...r })}>Editar</button></td></tr>)}</tbody></table></div>
    </div>
  );
}

export function HolidaysEditor({ holidays, hours }: { holidays: { date: string; description: string }[]; hours: { startHour: number; endHour: number } }) {
  const { pending, exec, Msg } = useRun();
  const [d, setD] = useState(""); const [desc, setDesc] = useState(""); const [h, setH] = useState(hours);
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4"><div><label className="label">Inicio de jornada</label><input type="number" min={0} max={23} className="input w-24" value={h.startHour} onChange={(e) => setH({ ...h, startHour: Number(e.target.value) })} /></div>
        <div><label className="label">Fin de jornada</label><input type="number" min={1} max={24} className="input w-24" value={h.endHour} onChange={(e) => setH({ ...h, endHour: Number(e.target.value) })} /></div>
        <button className="btn-secondary" disabled={pending} onClick={() => exec(() => settingAction("calendar.workHours", h) as Promise<Res>)}>Guardar jornada</button>
        <p className="hint">Días hábiles: lunes a viernes, excluyendo feriados.</p></div>
      <div className="card flex flex-wrap items-end gap-3 p-4"><div><label className="label">Fecha</label><input type="date" className="input" value={d} onChange={(e) => setD(e.target.value)} /></div>
        <div className="flex-1"><label className="label">Descripción</label><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
        <button className="btn-primary" disabled={pending} onClick={() => exec(() => holidayAction("add", d, desc) as Promise<Res>, "Feriado agregado.")}>Agregar feriado</button></div>
      <Msg />
      <div className="card"><ul className="divide-y divide-gray-100">{holidays.map((x) => <li key={x.date} className="flex items-center justify-between px-4 py-2 text-sm"><span><b>{x.date.split("-").reverse().join("/")}</b> · {x.description}</span>
        <button className="btn-ghost btn-sm text-red-700" onClick={() => exec(() => holidayAction("remove", x.date) as Promise<Res>, "Feriado eliminado.")}>Quitar</button></li>)}</ul></div>
    </div>
  );
}

export function DelegationForm({ users, canChooseFrom, delegations }: { users: { id: string; name: string }[]; canChooseFrom: boolean; delegations: { id: string; from: string; to: string; startsAt: string; endsAt: string; reason: string | null; isActive: boolean }[] }) {
  const { pending, exec, Msg } = useRun();
  const [v, setV] = useState({ fromUserId: "", toUserId: "", startsAt: "", endsAt: "", reason: "" });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-5">
        {canChooseFrom && <div><label className="label">Titular</label><select className="input" value={v.fromUserId} onChange={(e) => setV({ ...v, fromUserId: e.target.value })}><option value="">(yo)</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>}
        <div><label className="label">Delegado</label><select className="input" value={v.toUserId} onChange={(e) => setV({ ...v, toUserId: e.target.value })}><option value="">—</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div><label className="label">Desde</label><input type="date" className="input" value={v.startsAt} onChange={(e) => setV({ ...v, startsAt: e.target.value })} /></div>
        <div><label className="label">Hasta</label><input type="date" className="input" value={v.endsAt} onChange={(e) => setV({ ...v, endsAt: e.target.value })} /></div>
        <div><label className="label">Motivo</label><input className="input" value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="Vacaciones, licencia…" /></div>
      </div>
      <button className="btn-primary" disabled={pending} onClick={() => exec(() => delegationAction("create", v) as Promise<Res>, "Delegación registrada.")}>Registrar delegación</button><Msg />
      <table className="table"><thead><tr><th>Titular</th><th>Delegado</th><th>Período</th><th>Motivo</th><th>Estado</th><th></th></tr></thead>
        <tbody>{delegations.map((d) => <tr key={d.id}><td>{d.from}</td><td>{d.to}</td><td>{d.startsAt} → {d.endsAt}</td><td>{d.reason}</td><td>{d.isActive ? "Activa" : "Inactiva"}</td>
          <td>{d.isActive && <button className="btn-ghost btn-sm" onClick={() => exec(() => delegationAction("deactivate", { id: d.id }) as Promise<Res>, "Delegación desactivada.")}>Desactivar</button>}</td></tr>)}</tbody></table>
    </div>
  );
}

export function ImportWizard({ kinds, initial }: { kinds: { key: string; label: string; columns: string[] }[]; initial?: string }) {
  const { pending, exec, Msg, setMsg } = useRun();
  const [kind, setKind] = useState(initial ?? kinds[0].key);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ preview: any[]; total: number } | null>(null);
  const k = kinds.find((x) => x.key === kind)!;
  const go = (commit: boolean) => { if (!file) { setMsg({ ok: false, t: "Seleccione un archivo." }); return; }
    const fd = new FormData(); fd.set("kind", kind); fd.set("file", file); fd.set("commit", commit ? "1" : "0");
    exec(() => importAction(fd) as Promise<Res>, commit ? "Importación realizada." : "Vista previa generada.", (d) => { if (commit) { setPreview(null); setMsg({ ok: true, t: `Importados: ${d.committed.imported} · Omitidos: ${d.committed.skipped}` }); } else setPreview(d); }); };
  const csv = "\uFEFF" + k.columns.join(";") + "\n";
  return (
    <div className="space-y-4">
      <div className="card grid gap-3 p-4 sm:grid-cols-3">
        <div><label className="label">Tipo de importación</label><select className="input" value={kind} onChange={(e) => { setKind(e.target.value); setPreview(null); }}>{kinds.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></div>
        <div><label className="label">Archivo (CSV o XLSX)</label><input type="file" accept=".csv,.xlsx" className="text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} /></div>
        <div className="text-xs text-gray-600"><b>Columnas esperadas:</b> {k.columns.join(", ")}<br /><a className="text-brand-700 underline" download={`plantilla-${kind}.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}>Descargar plantilla</a></div>
        <div className="flex gap-2 sm:col-span-3"><button className="btn-secondary" disabled={pending} onClick={() => go(false)}>1. Vista previa y validación</button>
          <button className="btn-primary" disabled={pending || !preview} onClick={() => go(true)}>2. Confirmar importación</button><Msg /></div>
        {kind === "invgate" && <p className="text-xs text-amber-800 sm:col-span-3">Los tickets históricos se marcan como «Histórico» y NO disparan aprobaciones, notificaciones, movimientos de stock ni emisiones de NC. Requiere una exportación autorizada de InvGate.</p>}
      </div>
      {preview && (
        <div className="card overflow-x-auto">
          <div className="card-h"><span className="text-sm">Filas: {preview.total} · A crear: {preview.preview.filter((r) => r.action === "CREAR").length} · A actualizar: {preview.preview.filter((r) => r.action === "ACTUALIZAR").length} · Omitidas: {preview.preview.filter((r) => r.action === "OMITIR").length}</span></div>
          <table className="table text-xs"><thead><tr><th>Fila</th><th>Acción</th><th>Errores / duplicados</th>{k.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{preview.preview.map((r) => <tr key={r.row} className={r.errors.length ? "bg-red-50" : r.duplicate ? "bg-amber-50" : ""}><td>{r.row}</td><td>{r.action}</td><td className="text-red-700">{r.errors.join("; ")}{r.duplicate && !r.errors.length ? "Ya existe" : ""}</td>
              {k.columns.map((c) => <td key={c}>{r.data[c]}</td>)}</tr>)}</tbody></table>
        </div>)}
    </div>
  );
}
