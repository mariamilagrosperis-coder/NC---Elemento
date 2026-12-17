import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { db } from "../db";
import { users, sessions, accessLogs, passwordResets } from "../db/schema";
import { BusinessError } from "../services/errors";
import { enqueueEmail } from "../notifications/notify";
import { audit } from "../services/audit";

export const SESSION_COOKIE = "enc_session";
export const SESSION_TTL_HOURS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const verifyPassword = (p: string, h: string) => bcrypt.compare(p, h);

export function passwordPolicy(p: string): string | null {
  if (p.length < 10) return "La contraseña debe tener al menos 10 caracteres.";
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return "La contraseña debe combinar letras y números.";
  return null;
}

/** Limitador simple por IP en memoria (complementa el bloqueo por usuario persistido en la base). */
const ipHits = new Map<string, { n: number; until: number }>();
function ipLimited(ip: string) {
  const now = Date.now(); const h = ipHits.get(ip);
  if (!h || h.until < now) { ipHits.set(ip, { n: 1, until: now + 60_000 }); return false; }
  h.n++; return h.n > 20;
}

export async function login(username: string, password: string, meta: { ip?: string; userAgent?: string } = {}) {
  const uname = username.trim().toLowerCase();
  if (meta.ip && ipLimited(meta.ip)) throw new BusinessError("Demasiados intentos. Espere un minuto e intente nuevamente.");
  const [u] = await db.select().from(users).where(eq(users.username, uname));
  const log = (event: string, detail?: string, userId?: string) =>
    db.insert(accessLogs).values({ userId: userId ?? null, username: uname, event, ip: meta.ip, userAgent: meta.userAgent, detail });
  const generic = "Usuario o contraseña incorrectos.";
  if (!u) { await log("LOGIN_FAIL", "usuario inexistente"); throw new BusinessError(generic); }
  if (!u.isActive) { await log("LOGIN_FAIL", "usuario inactivo", u.id); throw new BusinessError(generic); }
  if (u.isLocked) { await log("LOGIN_FAIL", "usuario bloqueado por administrador", u.id); throw new BusinessError("Su usuario está bloqueado. Contacte al administrador."); }
  if (u.lockedUntil && u.lockedUntil > new Date()) { await log("LOGIN_FAIL", "bloqueo temporal", u.id); throw new BusinessError(`Usuario bloqueado temporalmente por intentos fallidos. Intente en ${LOCK_MINUTES} minutos.`); }
  if (process.env.APP_ENV === "production" && u.isDemo) { await log("LOGIN_FAIL", "usuario demo en producción", u.id); throw new BusinessError(generic); }
  const ok = await verifyPassword(password, u.passwordHash);
  if (!ok) {
    const failed = u.failedAttempts + 1;
    await db.update(users).set({ failedAttempts: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null }).where(eq(users.id, u.id));
    await log(failed >= MAX_FAILED ? "LOCKED" : "LOGIN_FAIL", `intento ${failed}`, u.id);
    throw new BusinessError(generic);
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600_000);
  await db.insert(sessions).values({ id: hashToken(token), userId: u.id, expiresAt, ip: meta.ip, userAgent: meta.userAgent });
  await db.update(users).set({ failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, u.id));
  await log("LOGIN_OK", undefined, u.id);
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  return { token, expiresAt, userId: u.id };
}

export async function validateSession(token: string | undefined) {
  if (!token) return null;
  const [s] = await db.select().from(sessions).where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return s ?? null;
}

export async function logout(token: string | undefined) {
  if (!token) return;
  const s = await validateSession(token);
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
  if (s) {
    const [u] = await db.select({ username: users.username }).from(users).where(eq(users.id, s.userId));
    await db.insert(accessLogs).values({ userId: s.userId, username: u?.username ?? "", event: "LOGOUT" });
  }
}

export async function requestPasswordReset(email: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  if (!u || !u.isActive) return; // no revelar si el correo existe
  const token = randomBytes(32).toString("base64url");
  await db.insert(passwordResets).values({ userId: u.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3600_000) });
  const url = `${process.env.APP_URL ?? "http://localhost:3000"}/restablecer?token=${token}`;
  await enqueueEmail(db, u.email, "[Elemento | Notas de Crédito] Recuperación de contraseña",
    `Hola ${u.firstName}:\n\nPara definir una nueva contraseña ingresá a:\n${url}\n\nEl enlace vence en 1 hora. Si no lo solicitaste, ignorá este correo.`);
  await db.insert(accessLogs).values({ userId: u.id, username: u.username, event: "PASSWORD_RESET", detail: "solicitud" });
}

export async function resetPassword(token: string, newPassword: string) {
  const err = passwordPolicy(newPassword);
  if (err) throw new BusinessError(err);
  const [r] = await db.select().from(passwordResets).where(and(eq(passwordResets.tokenHash, hashToken(token)), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, new Date())));
  if (!r) throw new BusinessError("El enlace es inválido o venció. Solicite uno nuevo.");
  await db.transaction(async (tx) => {
    await tx.update(passwordResets).set({ usedAt: new Date() }).where(eq(passwordResets.id, r.id));
    await tx.update(users).set({ passwordHash: await hashPassword(newPassword), failedAttempts: 0, lockedUntil: null, mustChangePassword: false, updatedAt: new Date() }).where(eq(users.id, r.userId));
    await tx.delete(sessions).where(eq(sessions.userId, r.userId));
    await audit(tx, { userId: r.userId, action: "PASSWORD_RESET", entity: "users", entityId: r.userId });
  });
}

export async function changePassword(userId: string, current: string, next: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u || !(await verifyPassword(current, u.passwordHash))) throw new BusinessError("La contraseña actual no es correcta.");
  const err = passwordPolicy(next);
  if (err) throw new BusinessError(err);
  await db.update(users).set({ passwordHash: await hashPassword(next), mustChangePassword: false, updatedAt: new Date() }).where(eq(users.id, userId));
  await audit(db, { userId, action: "PASSWORD_CHANGE", entity: "users", entityId: userId });
}
