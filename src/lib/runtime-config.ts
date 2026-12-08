/**
 * Runtime configuration rules, kept free of Next.js and database imports so the
 * server, the seed script, maintenance scripts and tests all apply the same checks.
 *
 * Every value is read from an explicit environment object, which keeps the rules
 * pure and lets the regression tests feed in hostile configurations.
 */

export const APP_ENVS = ["development", "test", "production"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

type Env = Record<string, string | undefined>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * APP_ENV must be exactly "development", "test" or "production". Unset means
 * production, so a missing variable never unlocks development features. Any
 * other value ("prod", "Production", "staging", " development") is rejected
 * rather than guessed at.
 */
export function parseAppEnv(raw: string | undefined): AppEnv {
  if (raw === undefined) return "production";
  if ((APP_ENVS as readonly string[]).includes(raw)) return raw as AppEnv;
  throw new ConfigError(
    `APP_ENV must be exactly one of ${APP_ENVS.join(", ")} (received ${JSON.stringify(raw.slice(0, 40))}). ` +
      "Leave it unset for production.",
  );
}

/** Development and test builds get demo accounts, the dev outbox and the MFA waiver. */
export function isDevelopmentEnv(env: AppEnv): boolean {
  return env === "development" || env === "test";
}

/** Strict integer parser: rejects "15m", "1e2", " 15", "" and out-of-range values. */
export function parseIntSetting(name: string, raw: string | undefined, def: number, min: number, max: number): number {
  if (raw === undefined || raw === "") return def;
  if (!/^\d+$/.test(raw)) throw new ConfigError(`${name} must be a whole number between ${min} and ${max}.`);
  const n = Number(raw);
  if (n < min || n > max) throw new ConfigError(`${name} must be between ${min} and ${max} (received ${n}).`);
  return n;
}

/** Staff idle-session expiry. Default 15 minutes; allowed 2–120. */
export const IDLE_TIMEOUT_DEFAULT_MINUTES = 15;
export function staffIdleTimeoutMinutes(env: Env): number {
  return parseIntSetting("STAFF_IDLE_TIMEOUT_MINUTES", env.STAFF_IDLE_TIMEOUT_MINUTES, IDLE_TIMEOUT_DEFAULT_MINUTES, 2, 120);
}

/** How many reverse proxies in front of the app append to X-Forwarded-For. */
export function trustedProxyHops(env: Env): number {
  return parseIntSetting("TRUSTED_PROXY_HOPS", env.TRUSTED_PROXY_HOPS, 0, 0, 5);
}

export type MailConfig =
  | { transport: "outbox" }
  | {
      transport: "smtp";
      host: string;
      port: number;
      secure: boolean;
      requireTls: boolean;
      user?: string;
      password?: string;
      from: string;
      timeoutMs: number;
    };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * MAIL_TRANSPORT=outbox stores messages in the development outbox table and is
 * refused in production. MAIL_TRANSPORT=smtp sends through an SMTP relay; outside
 * development and test it must use TLS (implicit TLS or required STARTTLS), and in
 * development it may only point at a local capture server so real people are never
 * e-mailed from a development database.
 */
export function mailConfig(env: Env, appEnv: AppEnv): MailConfig {
  const transport = env.MAIL_TRANSPORT ?? (appEnv === "production" ? undefined : "outbox");
  if (transport === undefined) throw new ConfigError("MAIL_TRANSPORT must be set to smtp in production.");
  if (transport === "outbox") {
    if (appEnv === "production") throw new ConfigError("MAIL_TRANSPORT=outbox is only allowed in development and test.");
    return { transport: "outbox" };
  }
  if (transport !== "smtp") throw new ConfigError(`MAIL_TRANSPORT must be "outbox" or "smtp" (received ${JSON.stringify(transport)}).`);
  const host = env.SMTP_HOST?.trim();
  if (!host) throw new ConfigError("SMTP_HOST is required when MAIL_TRANSPORT=smtp.");
  const secure = parseBool("SMTP_SECURE", env.SMTP_SECURE, false);
  const requireTls = parseBool("SMTP_REQUIRE_TLS", env.SMTP_REQUIRE_TLS, appEnv === "production");
  const port = parseIntSetting("SMTP_PORT", env.SMTP_PORT, secure ? 465 : 587, 1, 65535);
  const from = env.MAIL_FROM?.trim();
  if (!from || !/^[^<>\s]+@[^<>\s]+$|^.+<[^<>\s]+@[^<>\s]+>$/.test(from)) {
    throw new ConfigError('MAIL_FROM is required, e.g. "Aura Multi Hospitality <no-reply@example.org>".');
  }
  if (appEnv === "production" && !secure && !requireTls) {
    throw new ConfigError("Production SMTP must use TLS: set SMTP_SECURE=true (port 465) or SMTP_REQUIRE_TLS=true (STARTTLS).");
  }
  if (appEnv !== "production" && !LOCAL_HOSTS.has(host)) {
    throw new ConfigError("Outside production, SMTP_HOST may only be a local capture server (localhost).");
  }
  const user = env.SMTP_USER || undefined;
  const password = env.SMTP_PASSWORD || undefined;
  if ((user && !password) || (!user && password)) throw new ConfigError("Set both SMTP_USER and SMTP_PASSWORD, or neither.");
  const timeoutMs = parseIntSetting("SMTP_TIMEOUT_MS", env.SMTP_TIMEOUT_MS, 15_000, 1_000, 120_000);
  return { transport: "smtp", host, port, secure, requireTls, user, password, from, timeoutMs };
}

export type ScannerConfig =
  | { kind: "stub" }
  | { kind: "clamd"; host: string; port: number; timeoutMs: number; maxAttempts: number };

/**
 * MALWARE_SCANNER=clamd streams uploads to a ClamAV daemon (INSTREAM). The stub
 * scanner, which only recognises the EICAR test string, is refused in production.
 */
export function scannerConfig(env: Env, appEnv: AppEnv): ScannerConfig {
  const kind = env.MALWARE_SCANNER ?? (appEnv === "production" ? undefined : "stub");
  if (kind === undefined) throw new ConfigError("MALWARE_SCANNER must be set to clamd in production.");
  if (kind === "stub") {
    if (appEnv === "production") throw new ConfigError("MALWARE_SCANNER=stub is only allowed in development and test.");
    return { kind: "stub" };
  }
  if (kind !== "clamd") throw new ConfigError(`MALWARE_SCANNER must be "clamd" or "stub" (received ${JSON.stringify(kind)}).`);
  const host = env.CLAMD_HOST?.trim();
  if (!host) throw new ConfigError("CLAMD_HOST is required when MALWARE_SCANNER=clamd.");
  return {
    kind: "clamd",
    host,
    port: parseIntSetting("CLAMD_PORT", env.CLAMD_PORT, 3310, 1, 65535),
    timeoutMs: parseIntSetting("CLAMD_TIMEOUT_MS", env.CLAMD_TIMEOUT_MS, 30_000, 1_000, 300_000),
    maxAttempts: parseIntSetting("SCAN_MAX_ATTEMPTS", env.SCAN_MAX_ATTEMPTS, 5, 1, 20),
  };
}

export const SCAN_MAX_ATTEMPTS_DEFAULT = 5;

function parseBool(name: string, raw: string | undefined, def: boolean): boolean {
  if (raw === undefined || raw === "") return def;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new ConfigError(`${name} must be "true" or "false".`);
}

/**
 * Checks the whole runtime configuration and returns every problem found. The
 * server refuses to start (instrumentation.ts) while this list is non-empty.
 */
export function validateRuntimeConfig(env: Env): string[] {
  const problems: string[] = [];
  const check = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  };
  let appEnv: AppEnv;
  try {
    appEnv = parseAppEnv(env.APP_ENV);
  } catch (e) {
    // Without a valid APP_ENV no other rule can be applied safely.
    return [(e as Error).message];
  }
  if (appEnv === "production") {
    const secret = env.BETTER_AUTH_SECRET;
    if (!secret || secret.length < 32) problems.push("BETTER_AUTH_SECRET must be set to at least 32 random characters in production.");
    const url = env.BETTER_AUTH_URL;
    if (!url || !url.startsWith("https://")) problems.push("BETTER_AUTH_URL must be the public https:// address in production.");
    if (env.DEMO_PASSWORD) problems.push("DEMO_PASSWORD must not be set in production.");
    if (!env.TRUSTED_PROXY_HOPS || env.TRUSTED_PROXY_HOPS === "0") {
      problems.push("TRUSTED_PROXY_HOPS must be 1 or more in production (HTTPS terminates at a reverse proxy).");
    }
  }
  if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set.");
  check(() => staffIdleTimeoutMinutes(env));
  check(() => trustedProxyHops(env));
  check(() => mailConfig(env, appEnv));
  check(() => scannerConfig(env, appEnv));
  return problems;
}

/**
 * Client address from X-Forwarded-For, trusting only the entries appended by our
 * own proxies. Each trusted proxy appends the address it received the connection
 * from, so with N trusted hops the client is the Nth entry from the right; anything
 * further left was supplied by the client and may be forged. With no trusted hops
 * the header is ignored entirely.
 */
export function clientIpFromForwarded(forwardedFor: string | null | undefined, hops: number): string | null {
  if (hops <= 0 || !forwardedFor) return null;
  const parts = forwardedFor.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length < hops) return null;
  const ip = parts[parts.length - hops];
  return /^[0-9a-fA-F:.\[\]]{2,64}$/.test(ip) ? ip : null;
}
