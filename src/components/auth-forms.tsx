"use client";
import { useActionState } from "react";
import Link from "next/link";
import { loginAction, forgotAction, resetAction, changePasswordAction } from "@/app/actions/auth";

type S = { error?: string; ok?: string } | undefined;
function Msg({ s }: { s: S }) {
  if (!s) return null;
  return s.error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{s.error}</p> : s.ok ? <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{s.ok}</p> : null;
}
export function LoginForm({ demo }: { demo: boolean }) {
  const [s, act, pending] = useActionState(loginAction as (a: S, f: FormData) => Promise<S>, undefined);
  return (
    <form action={act} className="space-y-4">
      <div><label className="label" htmlFor="u">Usuario</label><input id="u" name="username" className="input" autoComplete="username" required autoFocus /></div>
      <div><label className="label" htmlFor="p">Contraseña</label><input id="p" name="password" type="password" className="input" autoComplete="current-password" required /></div>
      <Msg s={s} />
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Ingresando…" : "Ingresar"}</button>
      <div className="text-center"><Link href="/recuperar" className="text-sm text-brand-700 hover:underline">¿Olvidó su contraseña?</Link></div>
      {demo && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Ambiente de demostración: usuarios <b>admin</b>, <b>solicitante</b>, <b>gcomercial</b>, <b>logistica</b>, <b>deposito</b>, <b>facturacion</b>, <b>pmo</b>… — contraseña <b>Elemento2026</b>.</p>}
    </form>
  );
}
export function ForgotForm() {
  const [s, act, pending] = useActionState(forgotAction as (a: S, f: FormData) => Promise<S>, undefined);
  return (
    <form action={act} className="space-y-4">
      <div><label className="label" htmlFor="e">Correo corporativo</label><input id="e" name="email" type="email" className="input" required /></div>
      <Msg s={s} /><button className="btn-primary w-full" disabled={pending}>Enviar enlace</button>
      <div className="text-center"><Link href="/login" className="text-sm text-brand-700 hover:underline">Volver al inicio de sesión</Link></div>
    </form>
  );
}
export function ResetForm({ token }: { token: string }) {
  const [s, act, pending] = useActionState(resetAction as (a: S, f: FormData) => Promise<S>, undefined);
  return (
    <form action={act} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <div><label className="label">Nueva contraseña</label><input name="password" type="password" className="input" minLength={10} required /><p className="hint">Mínimo 10 caracteres, con letras y números.</p></div>
      <div><label className="label">Repetir contraseña</label><input name="password2" type="password" className="input" required /></div>
      <Msg s={s} /><button className="btn-primary w-full" disabled={pending}>Guardar</button>
      <div className="text-center"><Link href="/login" className="text-sm text-brand-700 hover:underline">Ir al inicio de sesión</Link></div>
    </form>
  );
}
export function ChangePasswordForm() {
  const [s, act, pending] = useActionState(changePasswordAction as (a: S, f: FormData) => Promise<S>, undefined);
  return (
    <form action={act} className="max-w-sm space-y-3">
      <div><label className="label">Contraseña actual</label><input name="current" type="password" className="input" required /></div>
      <div><label className="label">Nueva contraseña</label><input name="next" type="password" className="input" minLength={10} required /></div>
      <div><label className="label">Repetir nueva contraseña</label><input name="next2" type="password" className="input" required /></div>
      <Msg s={s} /><button className="btn-primary" disabled={pending}>Cambiar contraseña</button>
    </form>
  );
}
