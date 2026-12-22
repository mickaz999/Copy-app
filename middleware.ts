import { NextRequest, NextResponse } from "next/server";
import { COOKIE, verifyToken } from "@/lib/auth";

export async function middleware(req: NextRequest) {
  if (await verifyToken(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/"))
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!login|confidentialite|api/login|api/cron|api/report|rdv|l/|d/|c/|t/|api/transfert/|api/livraison/|api/espace/|api/drop/|api/booking/public|api/booking/manage|_next|favicon|manifest.webmanifest|sw.js|zip-sw.js|icons).*)"],
};
