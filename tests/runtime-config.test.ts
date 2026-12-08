import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clientIpFromForwarded,
  mailConfig,
  parseAppEnv,
  scannerConfig,
  staffIdleTimeoutMinutes,
  validateRuntimeConfig,
} from "@/lib/runtime-config";
import { mfaRequiredFor } from "@/server/env";

const INVALID_APP_ENVS = ["prod", "Production", "PRODUCTION", "staging", "dev", "Development", " development", "test ", "", "development,test"];

const goodProd = {
  APP_ENV: "production",
  DATABASE_URL: "postgresql://app@db/hims",
  BETTER_AUTH_SECRET: "x".repeat(40),
  BETTER_AUTH_URL: "https://his.example.org",
  TRUSTED_PROXY_HOPS: "1",
  MAIL_TRANSPORT: "smtp",
  SMTP_HOST: "smtp.example.org",
  SMTP_REQUIRE_TLS: "true",
  MAIL_FROM: "Riverbend General Hospital <no-reply@example.org>",
  MALWARE_SCANNER: "clamd",
  CLAMD_HOST: "clamav.internal",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("APP_ENV validation", () => {
  it("accepts exactly development, test and production; unset means production", () => {
    expect(parseAppEnv("development")).toBe("development");
    expect(parseAppEnv("test")).toBe("test");
    expect(parseAppEnv("production")).toBe("production");
    expect(parseAppEnv(undefined)).toBe("production");
  });

  it.each(INVALID_APP_ENVS)("rejects APP_ENV=%j", (value) => {
    expect(() => parseAppEnv(value)).toThrow(/APP_ENV must be exactly one of/);
    expect(validateRuntimeConfig({ ...goodProd, APP_ENV: value })).toEqual([expect.stringMatching(/APP_ENV/)]);
  });

  it.each(["prod", "staging", "Development"])("the server env module refuses to load with APP_ENV=%j", async (value) => {
    vi.stubEnv("APP_ENV", value);
    vi.resetModules();
    await expect(import("@/server/env")).rejects.toThrow(/APP_ENV must be exactly one of/);
  });

  it("instrumentation stops the process before serving when the configuration is invalid", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("APP_ENV", "prod");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { register } = await import("@/instrumentation");
    await register();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("instrumentation lets a valid configuration start", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const { register } = await import("@/instrumentation");
    await register(); // test environment from vitest.config.mts
    expect(exit).not.toHaveBeenCalled();
  });

  it("an invalid APP_ENV never yields the staff MFA waiver", () => {
    for (const value of INVALID_APP_ENVS) expect(mfaRequiredFor(value, "true")).toBe(true);
    expect(mfaRequiredFor("production", "true")).toBe(true);
    expect(mfaRequiredFor("development", "true")).toBe(false);
  });

  it("the demo seed refuses anything but an exact development or test APP_ENV", () => {
    for (const value of ["prod", "Production", "staging", ""]) {
      let status = 0;
      let output = "";
      try {
        execFileSync(process.execPath, [path.resolve("node_modules/tsx/dist/cli.mjs"), "prisma/seed.ts"], {
          env: { ...process.env, APP_ENV: value, DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" },
          stdio: "pipe",
        });
      } catch (e) {
        const err = e as { status: number; stderr: Buffer };
        status = err.status;
        output = err.stderr.toString();
      }
      expect(status).toBe(1);
      expect(output).toContain("Refusing to seed demo data");
    }
  });
});

describe("production configuration cannot fall back to development behaviour", () => {
  it("a complete production configuration passes", () => {
    expect(validateRuntimeConfig(goodProd)).toEqual([]);
  });

  it("requires a strong secret, an https URL and trusted proxy hops", () => {
    const problems = validateRuntimeConfig({ ...goodProd, BETTER_AUTH_SECRET: "short", BETTER_AUTH_URL: "http://his.example.org", TRUSTED_PROXY_HOPS: undefined });
    expect(problems.join("\n")).toMatch(/BETTER_AUTH_SECRET/);
    expect(problems.join("\n")).toMatch(/https/);
    expect(problems.join("\n")).toMatch(/TRUSTED_PROXY_HOPS/);
  });

  it("refuses the development outbox, the stub scanner and demo passwords in production", () => {
    expect(validateRuntimeConfig({ ...goodProd, MAIL_TRANSPORT: "outbox" }).join()).toMatch(/outbox is only allowed/);
    expect(validateRuntimeConfig({ ...goodProd, MAIL_TRANSPORT: undefined }).join()).toMatch(/MAIL_TRANSPORT must be set/);
    expect(validateRuntimeConfig({ ...goodProd, MALWARE_SCANNER: "stub" }).join()).toMatch(/stub is only allowed/);
    expect(validateRuntimeConfig({ ...goodProd, MALWARE_SCANNER: undefined }).join()).toMatch(/MALWARE_SCANNER must be set/);
    expect(validateRuntimeConfig({ ...goodProd, DEMO_PASSWORD: "x" }).join()).toMatch(/DEMO_PASSWORD/);
  });

  it("requires TLS for production SMTP and keeps development SMTP on localhost", () => {
    expect(() => mailConfig({ ...goodProd, SMTP_REQUIRE_TLS: "false" }, "production")).toThrow(/TLS/);
    expect(mailConfig({ ...goodProd, SMTP_REQUIRE_TLS: undefined }, "production")).toMatchObject({ requireTls: true });
    expect(() => mailConfig({ MAIL_TRANSPORT: "smtp", SMTP_HOST: "smtp.example.org", MAIL_FROM: "a@b.test" }, "development")).toThrow(/local capture/);
    expect(mailConfig({}, "development")).toEqual({ transport: "outbox" });
    expect(() => mailConfig({ MAIL_TRANSPORT: "sendmail" }, "development")).toThrow(/outbox" or "smtp/);
  });

  it("validates scanner and idle-timeout settings strictly", () => {
    expect(scannerConfig({}, "test")).toEqual({ kind: "stub" });
    expect(() => scannerConfig({ MALWARE_SCANNER: "clamd" }, "test")).toThrow(/CLAMD_HOST/);
    expect(staffIdleTimeoutMinutes({})).toBe(15);
    expect(staffIdleTimeoutMinutes({ STAFF_IDLE_TIMEOUT_MINUTES: "30" })).toBe(30);
    for (const bad of ["0", "1", "500", "15m", "1e1", "-5", " 15"]) {
      expect(() => staffIdleTimeoutMinutes({ STAFF_IDLE_TIMEOUT_MINUTES: bad })).toThrow(/STAFF_IDLE_TIMEOUT_MINUTES/);
    }
  });
});

describe("client address behind trusted proxies", () => {
  it("ignores X-Forwarded-For when no proxy is trusted", () => {
    expect(clientIpFromForwarded("203.0.113.9", 0)).toBeNull();
  });
  it("takes the entry appended by the trusted proxy, not a client-forged one", () => {
    expect(clientIpFromForwarded("1.2.3.4, 198.51.100.7", 1)).toBe("198.51.100.7");
    expect(clientIpFromForwarded("1.2.3.4, 198.51.100.7, 10.0.0.2", 2)).toBe("198.51.100.7");
  });
  it("returns nothing when the chain is shorter than the trusted hops or malformed", () => {
    expect(clientIpFromForwarded("198.51.100.7", 2)).toBeNull();
    expect(clientIpFromForwarded("<script>", 1)).toBeNull();
    expect(clientIpFromForwarded(null, 1)).toBeNull();
  });
});
