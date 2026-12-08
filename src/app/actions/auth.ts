"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import QRCode from "qrcode";
import { verifyPassword } from "better-auth/crypto";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { runAction, type ActionResult } from "@/server/action";
import { audit, auditSafe } from "@/server/audit";
import { asAuditActor, currentStaff, currentStaffSession, idleRemainingMs, safeStaffPath, staffForAction } from "@/server/actor";
import { DomainError, validationError } from "@/server/errors";
import { clientIp, throttle } from "@/server/throttle";
import { consumeTotpCode } from "@/server/mfa";
import { acceptPatientInvitation, acceptStaffInvitation, passwordSchema, stepUp, unlockStaffSession } from "@/server/services/security";

const credentials = z.object({
  email: z.email("Enter your e-mail address").transform((s) => s.trim().toLowerCase()),
  password: z.string().min(1, "Enter your password").max(200),
});

// A constant dummy hash keeps the response time similar for unknown accounts.
let dummyHash: string | null = null;
async function burnTime(password: string) {
  try {
    if (!dummyHash) {
      const { hashPassword } = await import("better-auth/crypto");
      dummyHash = await hashPassword("not-a-real-password-0");
    }
    await verifyPassword({ hash: dummyHash, password });
  } catch {
    /* ignore */
  }
}

function apiMessage(err: unknown): string {
  const e = err as { body?: { message?: string; code?: string }; message?: string };
  return e?.body?.code ?? e?.body?.message ?? e?.message ?? "";
}

async function signIn(kind: "STAFF" | "PATIENT", fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const { email, password } = credentials.parse(Object.fromEntries(fd));
    const ip = await clientIp();
    await throttle(`signin:ip:${ip}`, 30, 900);
    await throttle(`signin:acct:${email}`, 8, 900);
    const user = await prisma.user.findUnique({ where: { email } });
    const generic = validationError("The e-mail or password is incorrect.");
    if (!user || user.kind !== kind || user.status !== "ACTIVE") {
      await burnTime(password);
      await auditSafe({
        actor: user ? { userId: user.id, name: user.name, kind: user.kind } : null,
        action: "auth.sign_in",
        outcome: "FAILURE",
        details: { portal: kind.toLowerCase(), reason: !user ? "unknown_account" : user.status !== "ACTIVE" ? "disabled" : "wrong_portal" },
      });
      throw generic;
    }
    let res: unknown;
    try {
      res = await auth.api.signInEmail({ body: { email, password, rememberMe: false }, headers: await headers() });
    } catch (err) {
      await auditSafe({ actor: { userId: user.id, name: user.name, kind }, action: "auth.sign_in", outcome: "FAILURE", details: { reason: apiMessage(err).slice(0, 60) || "invalid_credentials" } });
      throw generic;
    }
    if (res && typeof res === "object" && "twoFactorRedirect" in res && (res as { twoFactorRedirect: boolean }).twoFactorRedirect) {
      await audit({ actor: { userId: user.id, name: user.name, kind }, action: "auth.sign_in_password_ok", details: { next: "mfa" } });
      return { ok: true, data: { mfa: true } };
    }
    await audit({ actor: { userId: user.id, name: user.name, kind }, action: "auth.sign_in" });
    return { ok: true, redirectTo: kind === "STAFF" ? "/staff" : "/patient" };
  });
}

export async function staffSignInAction(fd: FormData) {
  return signIn("STAFF", fd);
}

export async function patientSignInAction(fd: FormData) {
  return signIn("PATIENT", fd);
}

export async function verifySecondFactorAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const code = z.string().trim().min(6, "Enter the code").max(32).parse(fd.get("code"));
    const method = fd.get("method") === "backup" ? "backup" : "totp";
    const ip = await clientIp();
    await throttle(`mfa:ip:${ip}`, 20, 900);
    const invalidCode = () => validationError("That code is not valid. Check your authenticator app and try again.", { code: ["Invalid code"] });
    type Verified = { token?: string; user?: { id: string } } | null;
    let verified: Verified = null;
    try {
      if (method === "backup") await auth.api.verifyBackupCode({ body: { code }, headers: await headers() });
      else verified = (await auth.api.verifyTOTP({ body: { code: code.replace(/\s/g, "") }, headers: await headers() })) as Verified;
    } catch (err) {
      await auditSafe({ actor: null, action: "auth.mfa_verify", outcome: "FAILURE", details: { method, reason: apiMessage(err).slice(0, 60) } });
      throw invalidCode();
    }
    if (verified?.user?.id && !(await consumeTotpCode(verified.user.id, code.replace(/\s/g, "")))) {
      // Replayed code: withdraw the session that verification has just created.
      if (verified.token) await prisma.session.deleteMany({ where: { token: verified.token } });
      await auditSafe({ actor: null, action: "auth.mfa_verify", outcome: "FAILURE", entityType: "User", entityId: verified.user.id, details: { method, reason: "totp_reused" } });
      throw invalidCode();
    }
    const actor = await currentStaff();
    await audit({ actor: asAuditActor(actor), action: "auth.sign_in", details: { mfa: method } });
    return { ok: true, redirectTo: "/staff" };
  });
}

export async function signOutAction(fd: FormData) {
  const to = fd.get("portal") === "patient" ? "/patient/sign-in" : "/staff/sign-in";
  try {
    const h = await headers();
    const s = await auth.api.getSession({ headers: h });
    if (s) await audit({ actor: { userId: s.user.id, name: s.user.name, kind: (s.user as { kind?: "STAFF" | "PATIENT" }).kind ?? "STAFF" }, action: "auth.sign_out" });
    await auth.api.signOut({ headers: h });
  } catch {
    /* already signed out */
  }
  redirect(to);
}

export async function requestPasswordResetAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const email = z.email("Enter your e-mail address").parse(String(fd.get("email") ?? "").trim().toLowerCase());
    const ip = await clientIp();
    await throttle(`reset:ip:${ip}`, 10, 3600);
    await throttle(`reset:acct:${email}`, 3, 3600);
    try {
      const user = await prisma.user.findUnique({ where: { email } });
      if (user && user.status === "ACTIVE") {
        await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
        await auditSafe({ actor: { userId: user.id, name: user.name, kind: user.kind }, action: "auth.reset_request" });
      }
    } catch {
      // Same response either way: never reveal whether an account exists.
    }
    return { ok: true, message: "If an account exists for that address, a reset link has been sent. It expires in 1 hour." };
  });
}

export async function resetPasswordAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const token = z.string().min(10).parse(fd.get("token"));
    const newPassword = passwordSchema.parse(fd.get("password"));
    if (fd.get("password") !== fd.get("confirm")) throw validationError("Passwords do not match.", { confirm: ["Does not match"] });
    const ip = await clientIp();
    await throttle(`reset-confirm:ip:${ip}`, 10, 900);
    try {
      await auth.api.resetPassword({ body: { newPassword, token } });
    } catch {
      throw new DomainError("STATE", "This reset link is invalid, expired or already used. Request a new one.");
    }
    await auditSafe({ actor: null, action: "auth.reset_complete" });
    return { ok: true, message: "Your password has been changed. All existing sessions were signed out." };
  });
}

export async function acceptStaffInviteAction(token: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await acceptStaffInvitation(token, { password: String(fd.get("password") ?? ""), confirm: String(fd.get("confirm") ?? "") }, await clientIp());
    return { ok: true, message: "Your account is ready. Sign in to continue; you will be asked to set up two-step verification.", redirectTo: "/staff/sign-in?activated=1" };
  });
}

export async function acceptPatientInviteAction(token: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await acceptPatientInvitation(
      token,
      { password: String(fd.get("password") ?? ""), confirm: String(fd.get("confirm") ?? ""), dateOfBirth: String(fd.get("dateOfBirth") ?? "") },
      await clientIp(),
    );
    return { ok: true, message: "Your account is ready.", redirectTo: "/patient/sign-in?activated=1" };
  });
}

// ── MFA enrolment (signed-in staff) ─────────────────────────────────────────

export async function startMfaEnrolmentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction(undefined, { allowWithoutMfa: true });
    await throttle(`mfa-enrol:${actor.userId}`, 6, 900);
    const password = z.string().min(1, "Enter your password").parse(fd.get("password"));
    let res: { totpURI?: string; backupCodes?: string[] };
    try {
      res = (await auth.api.enableTwoFactor({ body: { password }, headers: await headers() })) as typeof res;
    } catch (err) {
      const m = apiMessage(err);
      if (/ALREADY/i.test(m)) throw new DomainError("STATE", "Two-step verification is already enabled.");
      throw validationError("That password is not correct.", { password: ["Incorrect password"] });
    }
    const svg = await QRCode.toString(res.totpURI ?? "", { type: "svg", margin: 1, width: 180 });
    const secret = new URL(res.totpURI ?? "otpauth://x").searchParams.get("secret") ?? "";
    await audit({ actor: asAuditActor(actor), action: "security.mfa_enrol_start", entityType: "User", entityId: actor.userId });
    return { ok: true, data: { svg, secret, backupCodes: res.backupCodes ?? [] } };
  });
}

export async function confirmMfaEnrolmentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction(undefined, { allowWithoutMfa: true });
    await throttle(`mfa-enrol:${actor.userId}`, 10, 900);
    const code = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code").parse(String(fd.get("code") ?? "").replace(/\s/g, ""));
    if (!(await consumeTotpCode(actor.userId, code))) {
      throw validationError("That code was already used. Wait for the next code and try again.", { code: ["Code already used"] });
    }
    try {
      await auth.api.verifyTOTP({ body: { code }, headers: await headers() });
    } catch {
      throw validationError("That code did not match. Wait for a new code and try again.", { code: ["Invalid code"] });
    }
    await audit({ actor: asAuditActor(actor), action: "security.mfa_enabled", entityType: "User", entityId: actor.userId });
    return { ok: true, message: "Two-step verification is on.", redirectTo: "/staff" };
  });
}

export async function changePasswordAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const h = await headers();
    const s = await auth.api.getSession({ headers: h });
    if (!s) throw new DomainError("UNAUTHENTICATED", "Sign in again.");
    await throttle(`pwchange:${s.user.id}`, 5, 900);
    const currentPassword = z.string().min(1, "Enter your current password").parse(fd.get("currentPassword"));
    const newPassword = passwordSchema.parse(fd.get("newPassword"));
    if (fd.get("newPassword") !== fd.get("confirm")) throw validationError("Passwords do not match.", { confirm: ["Does not match"] });
    try {
      await auth.api.changePassword({ body: { currentPassword, newPassword, revokeOtherSessions: true }, headers: h });
    } catch {
      throw validationError("The current password is not correct.", { currentPassword: ["Incorrect password"] });
    }
    await audit({ actor: { userId: s.user.id, name: s.user.name, kind: (s.user as { kind?: "STAFF" | "PATIENT" }).kind ?? "STAFF" }, action: "auth.password_change" });
    return { ok: true, message: "Password changed. Your other sessions were signed out." };
  });
}

export async function stepUpAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction("security.manage");
    await stepUp(actor, String(fd.get("password") ?? ""));
    return { ok: true, message: "Confirmed. Security changes are unlocked for 10 minutes." };
  });
}

/**
 * Keep-alive for the staff idle timer. The client sends it only after real
 * keyboard or pointer input (or the "Stay signed in" button), never on a timer.
 */
export async function keepAliveAction(): Promise<ActionResult> {
  return runAction(async () => {
    await staffForAction(undefined, { allowWithoutMfa: true });
    const state = await currentStaffSession();
    if (!state) throw new DomainError("UNAUTHENTICATED", "Your session has ended. Please sign in again.");
    return { ok: true, data: { remainingMs: idleRemainingMs(state.lastActivityAt) } };
  });
}

/** Re-authenticates a session locked for inactivity and returns to where the user was. */
export async function unlockSessionAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const next = safeStaffPath(String(fd.get("next") ?? ""));
    const state = await currentStaffSession();
    if (!state) throw new DomainError("UNAUTHENTICATED", "Your session has ended. Please sign in again.");
    if (!state.locked) return { ok: true, redirectTo: next };
    await unlockStaffSession(state.actor, String(fd.get("password") ?? "").slice(0, 200));
    return { ok: true, redirectTo: next };
  });
}
