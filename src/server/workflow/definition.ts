import { STAGE_TYPES, type Condition, type Outcome, type StageDef, type WorkflowContext, type WorkflowDef } from "./types";

export function evalCondition(c: Condition | undefined, ctx: WorkflowContext): boolean {
  if (!c) return true;
  if ("all" in c) return c.all.every((x) => evalCondition(x, ctx));
  if ("any" in c) return c.any.some((x) => evalCondition(x, ctx));
  if ("not" in c) return !evalCondition(c.not, ctx);
  const v = ctx[c.field];
  switch (c.op) {
    case "eq": return v === c.value;
    case "neq": return v !== c.value;
    case "in": return Array.isArray(c.value) && c.value.includes(v);
    case "nin": return Array.isArray(c.value) && !c.value.includes(v);
    case "gt": return Number(v) > Number(c.value);
    case "gte": return Number(v) >= Number(c.value);
    case "lt": return Number(v) < Number(c.value);
    case "lte": return Number(v) <= Number(c.value);
    case "truthy": return Boolean(v);
    case "falsy": return !v;
  }
}

export function getStage(def: WorkflowDef, key: string): StageDef {
  const s = def.stages.find((x) => x.key === key);
  if (!s) throw new Error(`Etapa inexistente en el circuito: ${key}`);
  return s;
}

/** Devuelve la etapa destino para un resultado; la primera transición cuya condición se cumple. */
export function nextStage(def: WorkflowDef, from: string, outcome: Outcome, ctx: WorkflowContext): StageDef | null {
  const t = def.transitions.filter((x) => x.from === from && x.on === outcome).find((x) => evalCondition(x.when, ctx));
  return t ? getStage(def, t.to) : null;
}

export function isAuto(stage: StageDef) {
  return STAGE_TYPES[stage.type].auto;
}

/** Acciones de usuario disponibles por tipo de etapa. */
export function stageActions(stage: StageDef): string[] {
  const info = stage.allowInfoRequest === false ? [] : ["SOLICITAR_INFO"];
  switch (stage.type) {
    case "APROBACION": return ["APROBAR", "RECHAZAR", ...info];
    case "VALIDACION": return ["VALIDAR", "RECHAZAR", ...info];
    case "TAREA_MANUAL":
    case "SOLICITUD_INFO":
    case "REFACTURACION": return ["COMPLETAR", ...info];
    case "LOGISTICA": return ["COMPLETAR", ...info];
    case "RECEPCION": return ["CONFIRMAR_RECEPCION", ...info];
    case "FACTURACION": return ["EMITIR_NC", ...info];
    default: return [];
  }
}

/** Resultados posibles con que una etapa puede salir (para validar transiciones). */
export function stageOutcomes(stage: StageDef): Outcome[] {
  switch (stage.type) {
    case "APROBACION": return ["APROBADA", "RECHAZADA"];
    case "VALIDACION": return ["VALIDADA", "RECHAZADA"];
    case "RECEPCION": return ["RECEPCION_TOTAL", "RECEPCION_PARCIAL"];
    case "FACTURACION": return ["NC_EMITIDA"];
    case "CIERRE": return [];
    default: return isAuto(stage) ? ["AUTO"] : ["COMPLETADA"];
  }
}

/** Validación estructural de una definición antes de publicarla. */
export function validateDefinition(def: WorkflowDef): string[] {
  const errors: string[] = [];
  if (!def || !Array.isArray(def.stages) || !Array.isArray(def.transitions)) return ["La definición debe tener «stages» y «transitions»."];
  const keys = new Set<string>();
  for (const s of def.stages) {
    if (!s.key || !/^[A-Z0-9_]+$/.test(s.key)) errors.push(`Clave de etapa inválida: «${s.key}» (usar MAYÚSCULAS_Y_GUIONES).`);
    if (keys.has(s.key)) errors.push(`Clave de etapa duplicada: ${s.key}`);
    keys.add(s.key);
    if (!(s.type in STAGE_TYPES)) errors.push(`Tipo de etapa desconocido en ${s.key}: ${s.type}`);
    if (!isAuto(s) && !s.responsibleKey && !s.assignTo) errors.push(`La etapa «${s.name}» requiere un responsable.`);
  }
  if (!keys.has(def.start)) errors.push("La etapa inicial no existe.");
  if (!def.stages.some((s) => s.type === "CIERRE")) errors.push("El circuito debe tener al menos una etapa de Cierre.");
  for (const t of def.transitions) {
    if (!keys.has(t.from)) errors.push(`Transición desde etapa inexistente: ${t.from}`);
    if (!keys.has(t.to)) errors.push(`Transición hacia etapa inexistente: ${t.to}`);
  }
  // Cada salida posible debe tener al menos una transición sin condición (o cubrirse con condiciones).
  for (const s of def.stages) {
    for (const o of stageOutcomes(s)) {
      if (o === "RECHAZADA") continue; // el rechazo definitivo lo resuelve el motor
      const ts = def.transitions.filter((t) => t.from === s.key && t.on === o);
      if (ts.length === 0) errors.push(`La etapa «${s.name}» no tiene transición para el resultado ${o}.`);
      else if (!ts.some((t) => !t.when)) errors.push(`La etapa «${s.name}» (${o}) no tiene transición por defecto sin condición.`);
    }
  }
  // Alcanzabilidad
  const reach = new Set<string>([def.start]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of def.transitions) if (reach.has(t.from) && !reach.has(t.to)) { reach.add(t.to); changed = true; }
  }
  for (const s of def.stages) if (!reach.has(s.key)) errors.push(`La etapa «${s.name}» no es alcanzable desde el inicio.`);
  return errors;
}

export type SimulationStep = { stage: StageDef; outcome: Outcome | null };

/**
 * Simula el recorrido «feliz» (aprobaciones aprobadas, recepción total salvo indicación)
 * para un contexto dado. No toca la base de datos.
 */
export function simulate(def: WorkflowDef, ctx: WorkflowContext, overrides: Record<string, Outcome> = {}): SimulationStep[] {
  const steps: SimulationStep[] = [];
  let stage: StageDef | null = getStage(def, def.start);
  for (let i = 0; stage && i < 50; i++) {
    if (stage.type === "CIERRE") { steps.push({ stage, outcome: null }); break; }
    const outcome: Outcome = overrides[stage.key] ?? defaultOutcome(stage, ctx);
    steps.push({ stage, outcome });
    stage = nextStage(def, stage.key, outcome, ctx);
  }
  return steps;
}

function defaultOutcome(stage: StageDef, ctx: WorkflowContext): Outcome {
  switch (stage.type) {
    case "APROBACION": return "APROBADA";
    case "VALIDACION": return "VALIDADA";
    case "RECEPCION": return ctx.receptionPartial ? "RECEPCION_PARCIAL" : "RECEPCION_TOTAL";
    case "FACTURACION": return "NC_EMITIDA";
    default: return isAuto(stage) ? "AUTO" : "COMPLETADA";
  }
}
