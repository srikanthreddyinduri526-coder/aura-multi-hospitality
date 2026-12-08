/**
 * Content-Security-Policy for HTML responses. A fresh nonce is generated for every
 * request in src/proxy.ts; Next.js reads it from the request's CSP header and adds
 * it to its own scripts and styles. 'strict-dynamic' lets those trusted scripts load
 * the app's chunks, while injected markup without the nonce cannot run.
 */
export function buildCsp(nonce: string, opts: { dev: boolean; upgradeInsecure: boolean }): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${opts.dev ? " 'unsafe-eval'" : ""}`,
    // Development tooling injects unhashed styles; production allows only nonce-tagged ones.
    `style-src 'self' ${opts.dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${opts.dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "report-uri /api/csp-report",
  ];
  if (opts.upgradeInsecure) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
