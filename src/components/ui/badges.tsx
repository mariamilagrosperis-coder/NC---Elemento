import { TICKET_STATUS, OPERATIONAL_STATUS, PRIORITIES } from "@/lib/constants";
import { semaphore, type Semaphore } from "@/lib/business-time";
import clsx from "clsx";

export function StatusBadge({ status, historical }: { status: string; historical?: boolean }) {
  if (historical) return <span className={clsx("badge", TICKET_STATUS.HISTORICO.color)}>Histórico · {TICKET_STATUS[status]?.label ?? status}</span>;
  const s = TICKET_STATUS[status] ?? { label: status, color: "bg-gray-100 text-gray-700" };
  return <span className={clsx("badge", s.color)}>{s.label}</span>;
}
export function OpStatus({ value }: { value?: string | null }) {
  return <span className="text-xs text-gray-600">{value ? OPERATIONAL_STATUS[value] ?? value : "—"}</span>;
}
export function PriorityBadge({ value }: { value: string }) {
  const c = { BAJA: "bg-gray-100 text-gray-600", MEDIA: "bg-sky-50 text-sky-700", ALTA: "bg-orange-50 text-orange-700", URGENTE: "bg-red-100 text-red-800" }[value] ?? "bg-gray-100";
  return <span className={clsx("badge", c)}>{PRIORITIES[value] ?? value}</span>;
}
const SEM: Record<Semaphore, { c: string; l: string }> = {
  VERDE: { c: "bg-emerald-500", l: "Dentro del plazo" }, AMARILLO: { c: "bg-amber-400", l: "Próximo a vencer" },
  ROJO: { c: "bg-red-600", l: "Fuera de término" }, GRIS: { c: "bg-gray-300", l: "Finalizado / cancelado" },
};
export function SemaphoreDot({ startedAt, dueAt, status, withLabel }: { startedAt?: Date | null; dueAt?: Date | null; status: string; withLabel?: boolean }) {
  const s = semaphore({ startedAt, dueAt, closed: ["COMPLETADA", "CANCELADA", "BORRADOR"].includes(status) });
  return (
    <span className="inline-flex items-center gap-1.5" title={SEM[s].l}>
      <span className={clsx("inline-block h-2.5 w-2.5 rounded-full", SEM[s].c)} aria-hidden />
      {withLabel ? <span className="text-xs text-gray-600">{SEM[s].l}</span> : <span className="sr-only">{SEM[s].l}</span>}
    </span>
  );
}
