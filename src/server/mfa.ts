import "server-only";
import { createHash } from "node:crypto";
import { DomainError } from "./errors";
import { throttle } from "./throttle";

/** Seconds a used TOTP code stays reserved: covers its ±1-step validity (~90 s). */
export const TOTP_REUSE_WINDOW_SECONDS = 120;

/**
 * A TOTP code may be used only once (ASVS V6.5.1). Each accepted code is
 * reserved per user with an atomic counter; any second use within the window,
 * including a concurrent one, returns false.
 */
export async function consumeTotpCode(userId: string, code: string): Promise<boolean> {
  const digest = createHash("sha256").update(code.replace(/\s/g, "")).digest("hex").slice(0, 32);
  try {
    await throttle(`totp-used:${userId}:${digest}`, 1, TOTP_REUSE_WINDOW_SECONDS);
    return true;
  } catch (err) {
    if (err instanceof DomainError && err.code === "RATE_LIMITED") return false;
    throw err;
  }
}
