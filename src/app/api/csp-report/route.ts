import { clientIp, throttle } from "@/server/throttle";

/**
 * Receives browser CSP violation reports and writes a short, structured line to the
 * server log for monitoring. Only directive and URL fields are kept (truncated);
 * nothing from the page body is stored. Requests are rate-limited by client IP.
 */
export async function POST(req: Request) {
  try {
    const ip = await clientIp();
    await throttle(`csp:${ip}`, 60, 60);
    const text = (await req.text()).slice(0, 8_000);
    const body = JSON.parse(text) as { "csp-report"?: Record<string, unknown> };
    const r = body["csp-report"] ?? {};
    const pick = (k: string) => String(r[k] ?? "").slice(0, 200);
    console.warn(
      JSON.stringify({
        event: "csp.violation",
        directive: pick("effective-directive") || pick("violated-directive"),
        blocked: pick("blocked-uri"),
        page: pick("document-uri").replace(/\?.*$/, ""),
        source: pick("source-file").replace(/\?.*$/, ""),
      }),
    );
  } catch {
    /* throttled or malformed report */
  }
  return new Response(null, { status: 204 });
}
