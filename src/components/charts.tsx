"use client";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const SERIES = "#257de0"; // slot 1 de la paleta categórica validada
const GRID = "#eeeeee"; const INK = "#666666";
const money = (v: number) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(v);

type Row = { key?: string; label: string; n: number; amount?: string | number };
/** Barras horizontales con tooltip y drill-down al listado filtrado. */
export function HBar({ data, link, metric = "n" }: { data: Row[]; link?: { base: string; param: string }; metric?: "n" | "amount" }) {
  const hrefFor = link ? (r: Row) => (r.key && r.key !== "-" ? `${link.base}${link.base.includes("?") ? "&" : "?"}${link.param}=${encodeURIComponent(r.key)}` : link.base) : undefined;
  const router = useRouter();
  const rows = data.map((d) => ({ ...d, value: metric === "n" ? Number(d.n) : Number(d.amount ?? 0) }));
  if (!rows.length) return <p className="text-sm text-gray-500">Sin datos para el período.</p>;
  return (
    <div style={{ height: Math.max(140, rows.length * 32 + 30) }}>
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 24, top: 4, bottom: 4 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" tick={{ fontSize: 11, fill: INK }} tickFormatter={(v) => (metric === "amount" ? money(v) : String(v))} allowDecimals={false} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="label" width={190} tick={{ fontSize: 11, fill: "#191919" }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} formatter={(v: any, _n: any, p: any) => [metric === "amount" ? money(v) : `${v} solicitudes · ${money(Number((p.payload as Row).amount ?? 0))}`, ""]} separator="" />
          <Bar dataKey="value" fill={SERIES} radius={[0, 4, 4, 0]} maxBarSize={22} cursor={hrefFor ? "pointer" : undefined}
            onClick={(d) => hrefFor && router.push(hrefFor(d as unknown as Row))} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
export function MonthlyLine({ data }: { data: { month: string; n: number; amount: string }[] }) {
  const rows = data.map((d) => ({ label: d.month.split("-").reverse().join("/"), n: Number(d.n) }));
  if (!rows.length) return <p className="text-sm text-gray-500">Sin datos.</p>;
  return (
    <div style={{ height: 220 }}>
      <ResponsiveContainer>
        <LineChart data={rows} margin={{ left: 0, right: 16, top: 8, bottom: 4 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: INK }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK }} axisLine={false} tickLine={false} width={32} />
          <Tooltip formatter={(v: any) => [`${v} solicitudes`, ""]} separator="" />
          <Line dataKey="n" stroke={SERIES} strokeWidth={2} dot={{ r: 4, fill: SERIES, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
