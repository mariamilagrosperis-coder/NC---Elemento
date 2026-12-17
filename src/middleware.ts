import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/recuperar", "/restablecer", "/api/cron", "/manifest.webmanifest", "/sw.js"];
/** Filtro liviano: sin cookie de sesión → login. La validación real de sesión y permisos ocurre en el servidor. */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();
  if (!req.cookies.get("enc_session")) {
    const url = req.nextUrl.clone(); url.pathname = "/login"; url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon|icon|apple-touch|logo).*)"] };
