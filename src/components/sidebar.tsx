"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import * as Icons from "lucide-react";
import clsx from "clsx";
import type { NavItem } from "@/lib/nav";

export function Shell({ nav, user, unread, children }: { nav: NavItem[]; user: { name: string; roles: string }; unread: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const path = usePathname();
  const groups = [...new Set(nav.map((n) => n.group))];
  const isActive = (href: string) => { const h = href.split("?")[0]; return h === "/" ? path === "/" : path === h || (path.startsWith(h + "/") && !nav.some((n) => n.href !== href && n.href.split("?")[0].length > h.length && path.startsWith(n.href.split("?")[0]))); };
  const side = (
    <nav className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-2 border-b border-gray-100 px-4">
        <img src="/logo.svg" alt="ELEMENTO" className={clsx("h-7", collapsed && "lg:hidden")} />
        {!collapsed && <span className="hidden text-[11px] font-medium leading-tight text-gray-500 xl:block">Gestión de<br />Notas de Crédito</span>}
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {groups.map((g) => (
          <div key={g} className="mb-3">
            {!collapsed && <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">{g}</div>}
            {nav.filter((n) => n.group === g).map((n) => {
              const Icon = (Icons as unknown as Record<string, Icons.LucideIcon>)[n.icon] ?? Icons.Circle;
              return (
                <Link key={n.href} href={n.href} onClick={() => setOpen(false)} title={n.label}
                  className={clsx("mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm", isActive(n.href) ? "bg-brand-50 font-semibold text-brand-700" : "text-gray-700 hover:bg-gray-100")}>
                  <Icon size={17} className="shrink-0" />
                  {!collapsed && <span className="truncate">{n.label}</span>}
                  {n.href === "/notificaciones" && unread > 0 && <span className="ml-auto rounded-full bg-brand-600 px-1.5 text-[10px] font-bold text-white">{unread}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <button onClick={() => setCollapsed(!collapsed)} className="hidden border-t border-gray-100 p-3 text-xs text-gray-500 hover:bg-gray-50 lg:block">
        {collapsed ? "»" : "« Contraer menú"}
      </button>
    </nav>
  );
  return (
    <div className="min-h-screen lg:flex">
      <aside className={clsx("fixed inset-y-0 left-0 z-40 w-72 border-r border-gray-200 bg-white transition-transform lg:static lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full", collapsed ? "lg:w-[68px]" : "lg:w-64")}>{side}</aside>
      {open && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-gray-200 bg-white/95 px-4 backdrop-blur lg:px-8">
          <button className="btn-ghost lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menú"><Icons.Menu size={20} /></button>
          <div className="hidden text-sm font-semibold text-gray-800 lg:block">ELEMENTO <span className="text-brand-600">|</span> Gestión de Notas de Crédito</div>
          <div className="flex items-center gap-2">
            <Link href="/notificaciones" className="btn-ghost relative" aria-label="Notificaciones"><Icons.Bell size={18} />
              {unread > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-brand-600" />}</Link>
            <Link href="/perfil" className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-gray-100">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{user.name.split(" ").map((x) => x[0]).slice(0, 2).join("")}</span>
              <span className="hidden text-left sm:block"><span className="block text-sm font-medium leading-tight">{user.name}</span><span className="block text-[11px] text-gray-500">{user.roles}</span></span>
            </Link>
            <form action="/logout" method="post"><button className="btn-ghost" title="Cerrar sesión" aria-label="Cerrar sesión"><Icons.LogOut size={18} /></button></form>
          </div>
        </header>
        <main className="mx-auto max-w-[1500px] p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
