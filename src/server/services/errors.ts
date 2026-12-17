/** Error de negocio con mensaje apto para mostrar al usuario. */
export class BusinessError extends Error {
  constructor(message: string, public code = "BUSINESS", public details?: unknown) { super(message); }
}
export class ForbiddenError extends BusinessError {
  constructor(message = "No tiene permisos para realizar esta acción.") { super(message, "FORBIDDEN"); }
}
export function friendlyError(e: unknown): string {
  if (e instanceof BusinessError) return e.message;
  const anyE = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  const pg = anyE?.cause ?? anyE;
  if (pg?.code === "23505") {
    if (pg.constraint?.includes("credit_note")) return "Ya existe una nota de crédito registrada con esa sociedad, tipo, letra, punto de venta y número.";
    if (pg.constraint?.includes("approvals_task")) return "Esta aprobación ya fue registrada.";
    return "El registro ya existe (dato duplicado).";
  }
  console.error(e);
  return "Ocurrió un error inesperado. Si persiste, contacte al administrador.";
}
