import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, newNonce } from "@/lib/csp";

/**
 * Runs before every page request (see the matcher below):
 * - generates a per-request nonce and the Content-Security-Policy that carries it;
 * - passes the requested path to Server Components (x-tessera-path), so a staff
 *   session that locked for inactivity can return to the same screen after unlock.
 * Client-supplied copies of both headers are overwritten.
 */
export function proxy(request: NextRequest) {
  const nonce = newNonce();
  const csp = buildCsp(nonce, {
    dev: process.env.NODE_ENV === "development",
    upgradeInsecure: process.env.APP_ENV === "production",
  });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  requestHeaders.set("x-tessera-path", (request.nextUrl.pathname + request.nextUrl.search).slice(0, 500));
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: API routes set their own headers (document downloads use a
      // sandboxed CSP), and static assets need none.
      source: "/((?!api/|_next/static|_next/image|icon.svg|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
