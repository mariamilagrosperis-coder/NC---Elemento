import Link from "next/link";
import { StatusBadge, SemaphoreDot, PriorityBadge } from "./ui/badges";
import { fmtDate, fmtMoney, daysSince } from "@/lib/format";
import { Empty } from "./ui/basic";

export type TicketRowLike = {
  id: string; number: string; status: string; createdAt: Date; currentStageName: string | null; stageStartedAt: Date | null; stageDueAt: Date | null;
  customerName: string; reasonCode: string; reasonName: string; assigneeFirst: string | null; assigneeLast: string | null; priority: string;
  estimatedAmount: string | null; currency: string; isHistorical: boolean; companyCode?: string; nextAction?: string;
};

const NEXT: Record<string, string> = {
  APROBACION: "Aprobar o rechazar", VALIDACION: "Validar", LOGISTICA: "Coordinar retiro / traslado", RECEPCION: "Confirmar recepción",
  FACTURACION: "Emitir NC y registrarla", REFACTURACION: "Registrar refacturación", TAREA_MANUAL: "Revisar y completar",
};
export const nextActionLabel = (stageType?: string | null, status?: string) =>
  status === "PENDIENTE_INFORMACION" ? "Responder información" : status === "RECHAZADA" ? "Cancelar solicitud rechazada" : status === "BORRADOR" ? "Completar y enviar" : (stageType && NEXT[stageType]) || "—";

export function TicketTable({ rows, empty = "No hay solicitudes para mostrar.", showAmount = true }: { rows: TicketRowLike[]; empty?: string; showAmount?: boolean }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead><tr>
          <th></th><th>Ticket</th><th>Cliente</th><th>Motivo</th><th>Creación</th><th>Estado</th><th>Etapa actual</th><th>Responsable</th><th className="text-right">Días</th>
          {showAmount && <th className="text-right">Importe</th>}<th>Próxima acción</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id + (r.nextAction ?? "")}>
              <td><SemaphoreDot startedAt={r.stageStartedAt} dueAt={r.stageDueAt} status={r.status} /></td>
              <td className="whitespace-nowrap font-medium"><Link className="text-brand-700 hover:underline" href={`/solicitudes/${r.id}`}>{r.number}</Link>
                <div className="mt-0.5"><PriorityBadge value={r.priority} /></div></td>
              <td className="max-w-[220px]"><div className="truncate">{r.customerName}</div>{r.companyCode && <div className="text-xs text-gray-500">{r.companyCode}</div>}</td>
              <td className="max-w-[200px]"><div className="truncate" title={r.reasonName}>{r.reasonCode} · {r.reasonName.replace(/^NC /, "")}</div></td>
              <td className="whitespace-nowrap">{fmtDate(r.createdAt)}</td>
              <td><StatusBadge status={r.status} historical={r.isHistorical} /></td>
              <td className="max-w-[220px] text-xs text-gray-700">{r.currentStageName ?? "—"}</td>
              <td className="whitespace-nowrap text-xs">{r.assigneeFirst ? `${r.assigneeFirst} ${r.assigneeLast}` : r.status === "EN_PROCESO" ? "Equipo del rol" : "—"}</td>
              <td className="text-right tabular-nums">{daysSince(r.createdAt)}</td>
              {showAmount && <td className="whitespace-nowrap text-right tabular-nums">{fmtMoney(r.estimatedAmount, r.currency)}</td>}
              <td className="text-xs text-gray-700">{r.nextAction ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
