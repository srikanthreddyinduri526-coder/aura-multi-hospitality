import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

// SEC-09: Cross-Origin-Opener-Policy was missing from every response.
describe("security headers", () => {
  it("every route sends the baseline hardening headers, including cross-origin isolation", async () => {
    const rules = await nextConfig.headers!();
    const all = rules.find((r) => r.source === "/:path*");
    const h = Object.fromEntries((all?.headers ?? []).map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("same-origin");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["cross-origin-resource-policy"]).toBe("same-origin");
    const staff = rules.find((r) => r.source === "/staff/:path*");
    expect(staff?.headers.find((x) => x.key === "Permissions-Policy")?.value).toBe("camera=(), microphone=(self), geolocation=()");
  });

  it("API responses can never render as documents", async () => {
    const rules = await nextConfig.headers!();
    const api = rules.find((r) => r.source === "/api/:path*");
    expect(api?.headers.find((x) => x.key === "Content-Security-Policy")?.value).toMatch(/default-src 'none'.*sandbox/);
  });
});
