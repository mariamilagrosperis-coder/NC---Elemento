"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { login, logout, requestPasswordReset, resetPassword, changePassword, SESSION_COOKIE } from "@/server/auth/core";
import { requestMeta, requireUser } from "@/server/auth/session";
import { friendlyError } from "@/server/services/errors";

export async function loginAction(_: unknown, fd: FormData) {
  try {
    const { token, expiresAt } = await login(String(fd.get("username") ?? ""), String(fd.get("password") ?? ""), await requestMeta());
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: expiresAt });
  } catch (e) { return { error: friendlyError(e) }; }
  redirect("/");
}
export async function logoutAction() {
  const c = await cookies();
  await logout(c.get(SESSION_COOKIE)?.value);
  c.delete(SESSION_COOKIE);
  redirect("/login");
}
export async function forgotAction(_: unknown, fd: FormData) {
  try { await requestPasswordReset(String(fd.get("email") ?? "")); } catch (e) { return { error: friendlyError(e) }; }
  return { ok: "Si el correo corresponde a un usuario activo, recibirá un enlace para definir una nueva contraseña." };
}
export async function resetAction(_: unknown, fd: FormData) {
  if (fd.get("password") !== fd.get("password2")) return { error: "Las contraseñas no coinciden." };
  try { await resetPassword(String(fd.get("token")), String(fd.get("password"))); } catch (e) { return { error: friendlyError(e) }; }
  return { ok: "Contraseña actualizada. Ya puede iniciar sesión." };
}
export async function changePasswordAction(_: unknown, fd: FormData) {
  const u = await requireUser();
  if (fd.get("next") !== fd.get("next2")) return { error: "Las contraseñas nuevas no coinciden." };
  try { await changePassword(u.id, String(fd.get("current")), String(fd.get("next"))); } catch (e) { return { error: friendlyError(e) }; }
  return { ok: "Contraseña actualizada." };
}
