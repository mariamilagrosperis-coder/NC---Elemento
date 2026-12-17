import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SESSION_COOKIE, validateSession } from "./core";
import { loadUserContext, can, canAny, type CurrentUser } from "./permissions";

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const s = await validateSession(token);
  if (!s) return null;
  return loadUserContext(s.userId);
});

/** Para páginas y acciones: exige sesión y, opcionalmente, alguno de los permisos indicados. */
export async function requireUser(...anyOf: string[]): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (anyOf.length && !canAny(u, ...anyOf)) redirect("/sin-permiso");
  return u;
}

export async function requestMeta() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? undefined, userAgent: h.get("user-agent") ?? undefined };
}
export { can, canAny };
