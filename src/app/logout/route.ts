import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { logout, SESSION_COOKIE } from "@/server/auth/core";

export async function POST(req: Request) {
  const c = await cookies();
  await logout(c.get(SESSION_COOKIE)?.value);
  c.delete(SESSION_COOKIE);
  return NextResponse.redirect(new URL("/login", req.url), 303);
}
