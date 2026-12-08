// Regression tests for authentication findings of the 2026-12-08 security assessment.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { consumeTotpCode } from "@/server/mfa";

describe("SEC-04: one-time use of TOTP codes (ASVS V6.5.1)", () => {
  it("a code is accepted once per user and refused when replayed", async () => {
    const user = randomUUID();
    expect(await consumeTotpCode(user, "123456")).toBe(true);
    expect(await consumeTotpCode(user, "123456")).toBe(false);
    expect(await consumeTotpCode(user, "123 456")).toBe(false); // spacing does not make it a new code
    expect(await consumeTotpCode(user, "654321")).toBe(true); // the next code works
  });

  it("the same code for a different user is independent", async () => {
    const code = "777777";
    expect(await consumeTotpCode(randomUUID(), code)).toBe(true);
    expect(await consumeTotpCode(randomUUID(), code)).toBe(true);
  });

  it("concurrent submissions of one code: exactly one wins", async () => {
    const user = randomUUID();
    const results = await Promise.all(Array.from({ length: 8 }, () => consumeTotpCode(user, "246810")));
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});
