import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import { prisma } from "./db";
import { auth } from "./auth";
import { auditSafe, type AuditActor } from "./audit";
import { DomainError, forbiddenError } from "./errors";
import { staffIdleTimeoutMs, staffMfaRequired } from "./env";
import { permissionsFor, type Permission, type Role } from "@/lib/permissions";

export type StaffActor = {
  kind: "STAFF";
  userId: string;
  staffId: string;
  name: string;
  email: string;
  title: string | null;
  roles: Role[];
  perms: Set<Permission>;
  careScope: "ASSIGNED" | "DEPARTMENT" | "HOSPITAL";
  departmentId: string | null;
  wardIds: string[];
  isClinician: boolean;
  mfaEnabled: boolean;
  sessionId: string | null;
  stepUpAt: Date | null;
};

export type PatientActor = {
  kind: "PATIENT";
  userId: string;
  patientId: string;
  name: string;
  email: string;
  sessionId: string | null;
};

export const asAuditActor = (a: StaffActor | PatientActor | null): AuditActor =>
  a ? { userId: a.userId, name: a.name, kind: a.kind } : null;

/** Load the staff actor for a user id, re-reading roles and status from the database. */
export async function loadStaffActor(
  userId: string,
  session?: { id: string; stepUpAt: Date | null } | null,
): Promise<StaffActor | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { staff: { include: { wards: true } } },
  });
  if (!user || user.kind !== "STAFF" || user.status !== "ACTIVE" || !user.staff) return null;
  const s = user.staff;
  const roles = s.roles as Role[];
  return {
    kind: "STAFF",
    userId: user.id,
    staffId: s.id,
    name: s.displayName,
    email: user.email,
    title: s.title,
    roles,
    perms: permissionsFor(roles),
    careScope: s.careScope,
    departmentId: s.departmentId,
    wardIds: s.wards.map((w) => w.wardId),
    isClinician: s.isClinician,
    mfaEnabled: !!user.twoFactorEnabled,
    sessionId: session?.id ?? null,
    stepUpAt: session?.stepUpAt ?? null,
  };
}

export async function loadPatientActor(
  userId: string,
  session?: { id: string } | null,
): Promise<PatientActor | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { patientLink: { include: { patient: true } } },
  });
  if (!user || user.kind !== "PATIENT" || user.status !== "ACTIVE" || !user.patientLink) return null;
  const p = user.patientLink.patient;
  return {
    kind: "PATIENT",
    userId: user.id,
    patientId: p.id,
    name: `${p.firstName} ${p.lastName}`,
    email: user.email,
    sessionId: session?.id ?? null,
  };
}

/** Validates the session cookie against the session table (no cookie cache). */
export const currentSession = cache(async () => {
  const res = await auth.api.getSession({ headers: await headers() });
  if (!res) return null;
  const row = await prisma.session.findUnique({
    where: { id: res.session.id },
    select: { id: true, stepUpAt: true, userId: true, expiresAt: true, lastActivityAt: true },
  });
  if (!row || row.expiresAt < new Date()) return null;
  return row;
});

// ── Staff idle-session expiry ───────────────────────────────────────────────
//
// A staff session locks once STAFF_IDLE_TIMEOUT_MINUTES pass without deliberate
// activity. Only two things count as activity: a successful staff server action
// (a form the user submitted) and the client's keep-alive, which is sent only in
// response to real keyboard or pointer input. Page renders, prefetches, refreshes
// and the idle-status endpoint never extend the session, so nothing running in
// the background can keep an unattended workstation signed in.

/** Writes are skipped when activity was recorded this recently. */
const ACTIVITY_WRITE_INTERVAL_MS = 30_000;

export function idleDeadline(lastActivityAt: Date): Date {
  return new Date(lastActivityAt.getTime() + staffIdleTimeoutMs());
}

export function idleRemainingMs(lastActivityAt: Date, now = Date.now()): number {
  return Math.max(0, idleDeadline(lastActivityAt).getTime() - now);
}

export function isIdleExpired(lastActivityAt: Date, now = Date.now()): boolean {
  return now >= idleDeadline(lastActivityAt).getTime();
}

/** Staff actor plus the session's idle state. `locked` sessions must re-authenticate. */
export const currentStaffSession = cache(
  async (): Promise<{ actor: StaffActor; locked: boolean; lastActivityAt: Date } | null> => {
    const s = await currentSession();
    if (!s) return null;
    const actor = await loadStaffActor(s.userId, s);
    if (!actor) return null;
    return { actor, locked: isIdleExpired(s.lastActivityAt), lastActivityAt: s.lastActivityAt };
  },
);

/** The signed-in staff member, or null when signed out or locked for inactivity. */
export const currentStaff = cache(async (): Promise<StaffActor | null> => {
  const r = await currentStaffSession();
  return r && !r.locked ? r.actor : null;
});

/**
 * Records deliberate activity. The condition on lastActivityAt keeps a locked
 * session locked even if two requests race at the deadline.
 */
export async function touchStaffActivity(sessionId: string): Promise<Date> {
  const now = new Date();
  await prisma.session.updateMany({
    where: {
      id: sessionId,
      lastActivityAt: { lt: new Date(now.getTime() - ACTIVITY_WRITE_INTERVAL_MS), gt: new Date(now.getTime() - staffIdleTimeoutMs()) },
    },
    data: { lastActivityAt: now },
  });
  const row = await prisma.session.findUnique({ where: { id: sessionId }, select: { lastActivityAt: true } });
  return row?.lastActivityAt ?? now;
}

/** Same-origin staff path to return to after unlocking, from the proxy's request header. */
async function currentStaffPath(): Promise<string> {
  const p = (await headers()).get("x-tessera-path") ?? "";
  return safeStaffPath(p);
}

export function safeStaffPath(p: string | null | undefined): string {
  return p && p.length < 500 && /^\/staff(?:[/?][^\\\s]*)?$/.test(p) && !p.startsWith("/staff//") && !p.startsWith("/staff/locked")
    ? p
    : "/staff";
}

export const currentPatient = cache(async (): Promise<PatientActor | null> => {
  const s = await currentSession();
  return s ? loadPatientActor(s.userId, s) : null;
});

export function can(actor: StaffActor, perm: Permission): boolean {
  return actor.perms.has(perm);
}
export function canAny(actor: StaffActor, perms: readonly Permission[]): boolean {
  return perms.some((p) => actor.perms.has(p));
}

/** Throws (and audits) unless the actor holds the permission. */
export async function authorize(
  actor: StaffActor,
  perm: Permission | readonly Permission[],
  ctx?: { entityType?: string; entityId?: string; patientId?: string },
): Promise<void> {
  const list = Array.isArray(perm) ? perm : [perm as Permission];
  if (canAny(actor, list)) return;
  await auditSafe({
    actor: asAuditActor(actor),
    action: "access.denied",
    outcome: "DENIED",
    entityType: ctx?.entityType,
    entityId: ctx?.entityId,
    patientId: ctx?.patientId,
    details: { required: list.join("|") },
  });
  throw forbiddenError();
}

// ── Page guards (Server Components) ──────────────────────────────────────────

export async function requireStaff(
  perm?: Permission | readonly Permission[],
  opts?: { allowWithoutMfa?: boolean },
): Promise<StaffActor> {
  const state = await currentStaffSession();
  if (!state) redirect("/staff/sign-in");
  if (state.locked) redirect(`/staff/locked?next=${encodeURIComponent(await currentStaffPath())}`);
  const actor = state.actor;
  if (!opts?.allowWithoutMfa && staffMfaRequired() && !actor.mfaEnabled) {
    redirect("/staff/account/security?mfa=required");
  }
  if (perm) {
    try {
      await authorize(actor, perm);
    } catch {
      forbidden();
    }
  }
  return actor;
}

export async function requirePatient(): Promise<PatientActor> {
  const actor = await currentPatient();
  if (!actor) redirect("/patient/sign-in");
  return actor;
}

// ── Action guards (Server Actions / Route Handlers) ─────────────────────────

export async function staffForAction(
  perm?: Permission | readonly Permission[],
  opts?: { allowWithoutMfa?: boolean },
): Promise<StaffActor> {
  const state = await currentStaffSession();
  if (!state) throw new DomainError("UNAUTHENTICATED", "Your session has ended. Please sign in again.");
  if (state.locked) {
    throw new DomainError("UNAUTHENTICATED", "Your session was locked after a period of inactivity. Unlock it to continue.");
  }
  const actor = state.actor;
  if (!opts?.allowWithoutMfa && staffMfaRequired() && !actor.mfaEnabled) {
    throw new DomainError("FORBIDDEN", "Set up two-step verification before continuing.");
  }
  if (perm) await authorize(actor, perm);
  // A submitted staff action is deliberate activity.
  if (actor.sessionId) await touchStaffActivity(actor.sessionId);
  return actor;
}

export async function patientForAction(): Promise<PatientActor> {
  const actor = await currentPatient();
  if (!actor) throw new DomainError("UNAUTHENTICATED", "Your session has ended. Please sign in again.");
  return actor;
}

export const STEP_UP_WINDOW_MS = 10 * 60 * 1000;

export function hasFreshStepUp(actor: StaffActor): boolean {
  return !!actor.stepUpAt && Date.now() - actor.stepUpAt.getTime() < STEP_UP_WINDOW_MS;
}
