import Link from "next/link";
import type { ReactNode } from "react";
import clsx from "clsx";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="h1">{title}</h1>{subtitle && <p className="muted mt-1">{subtitle}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
export function Kpi({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: string; href?: string; tone?: "red" | "amber" | "green" }) {
  const body = (
    <div className={clsx("card h-full p-4 transition", href && "hover:border-brand-200 hover:shadow")}>
      <div className="text-xs font-medium text-gray-500">{label}</div>
      <div className={clsx("mt-1 font-semibold tabular-nums", typeof value === "string" && value.length > 11 ? "text-lg" : "text-2xl", tone === "red" && "text-red-700", tone === "amber" && "text-amber-700", tone === "green" && "text-emerald-700")}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-gray-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">{children}</div>;
}
export function Section({ title, actions, children, className }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("card", className)}>
      <div className="card-h"><h2 className="card-t">{title}</h2>{actions}</div>
      <div className="card-b">{children}</div>
    </section>
  );
}
export function Pagination({ page, size, total, params }: { page: number; size: number; total: number; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const href = (p: number) => "?" + new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) }).toString();
  return (
    <div className="flex items-center justify-between px-1 pt-3 text-sm text-gray-600">
      <span>{total} resultado{total === 1 ? "" : "s"}</span>
      <div className="flex gap-1">
        {page > 1 && <Link className="btn-secondary btn-sm" href={href(page - 1)}>Anterior</Link>}
        <span className="px-2 py-1">Página {page} de {pages}</span>
        {page < pages && <Link className="btn-secondary btn-sm" href={href(page + 1)}>Siguiente</Link>}
      </div>
    </div>
  );
}
