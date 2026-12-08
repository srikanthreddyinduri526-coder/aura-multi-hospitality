import "server-only";
import { isDevelopmentEnv, parseAppEnv, staffIdleTimeoutMinutes, trustedProxyHops, type AppEnv } from "@/lib/runtime-config";

/**
 * Parsed once at module load: an unknown APP_ENV throws here, so no server module
 * that depends on the environment can load with a guessed value. instrumentation.ts
 * runs the full validation before the server accepts requests.
 */
export const appEnv: AppEnv = parseAppEnv(process.env.APP_ENV);

export const isProduction = appEnv === "production";

/** Demo accounts, the dev outbox and the MFA waiver only exist outside production. */
export const isDevelopment = isDevelopmentEnv(appEnv);

/**
 * Staff must enrol MFA before using the portal unless this is a development
 * environment that explicitly waives it. The waiver is ignored in production.
 */
export function staffMfaRequired(): boolean {
  return mfaRequiredFor(appEnv, process.env.ALLOW_STAFF_WITHOUT_MFA);
}

/** Pure rule behind staffMfaRequired: the waiver never applies in production. */
export function mfaRequiredFor(env: string, waiver: string | undefined): boolean {
  if (env !== "development" && env !== "test") return true;
  return waiver !== "true";
}

export function baseUrl(): string {
  return process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
}

export function storageDir(): string {
  return process.env.STORAGE_DIR ?? "./storage/private";
}

/** Uploaded files wait here until the malware scan reports them clean. */
export function quarantineDir(): string {
  return process.env.QUARANTINE_DIR ?? "./storage/quarantine";
}

export function staffIdleTimeoutMs(): number {
  return staffIdleTimeoutMinutes(process.env) * 60_000;
}

export function proxyHops(): number {
  return trustedProxyHops(process.env);
}
