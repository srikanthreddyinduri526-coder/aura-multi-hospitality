import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { prisma } from "../db";
import { COMMON_PASSWORDS } from "../common-passwords";
import { AccountStatus, AuditOutcome } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, hasFreshStepUp, type StaffActor } from "../actor";
import { audit, auditSafe } from "../audit";
import { DomainError, isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { throttle } from "../throttle";
import { deliverMessage } from "../mailer";
import { baseUrl, isDevelopment } from "../env";
import { PRIVILEGED_ROLES, ROLES, type Role } from "@/lib/permissions";
import { hashToken, INVITE_TTL_HOURS, newToken, PAGE_SIZE } from "./patients";

/**
 * Context-specific words (ASVS V6.2.11). A password built mostly from one of
 * these (e.g. "Riverbend2026") is refused; a long passphrase that merely contains
 * one is fine.
 */
export const PASSWORD_CONTEXT_WORDS = ["riverbend", "tessera", "hospital", "password", "welcome", "letmein", "qwerty"] as const;

export function passwordProblem(p: string): string | null {
  const lower = p.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return "This password is too common. Choose a longer phrase that is unique to you.";
  for (const w of PASSWORD_CONTEXT_WORDS) {
    if (lower.includes(w) && lower.replace(w, "").replace(/[^a-z]/g, "").length < 6) {
      return "Avoid passwords built from the hospital's name or obvious words.";
    }
  }
  return null;
}

/**
 * Length-based policy (ASVS V6.2.1/6.2.5/6.2.9): 10–128 characters of any kind,
 * no composition rules, checked against common passwords (V6.2.4) and context
 * words (V6.2.11). The value is never trimmed or otherwise modified (V6.2.8).
 */
export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Use at most 128 characters")
  .superRefine((p, ctx) => {
    const problem = passwordProblem(p);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

function requireStepUp(actor: StaffActor) {
  if (!hasFreshStepUp(actor)) {
    throw new DomainError("FORBIDDEN", "Confirm your password to continue (re-authentication is required for security changes).");
  }
}

/** Re-authentication for high-impact changes; valid for 10 minutes on this session. */
export async function stepUp(actor: StaffActor, password: string) {
  await throttle(`stepup:${actor.userId}`, 5, 600);
  if (!actor.sessionId) throw new DomainError("UNAUTHENTICATED", "Sign in again.");
  const account = await prisma.account.findFirst({ where: { userId: actor.userId, providerId: "credential" } });
  const ok = !!account?.password && (await verifyPassword({ hash: account.password, password }));
  if (!ok) {
    await auditSafe({ actor: asAuditActor(actor), action: "auth.step_up", outcome: "FAILURE", entityType: "User", entityId: actor.userId });
    throw validationError("That password is not correct.", { password: ["Incorrect password"] });
  }
  await prisma.session.update({ where: { id: actor.sessionId }, data: { stepUpAt: new Date() } });
  await audit({ actor: asAuditActor(actor), action: "auth.step_up", entityType: "User", entityId: actor.userId });
}

export const UNLOCK_MAX_ATTEMPTS = 5;

/**
 * Re-authenticates a staff session that locked after inactivity. The password of
 * the session's own user is required; after UNLOCK_MAX_ATTEMPTS wrong passwords
 * the session is deleted and the user must sign in again (with MFA).
 */
export async function unlockStaffSession(actor: StaffActor, password: string): Promise<void> {
  if (!actor.sessionId) throw new DomainError("UNAUTHENTICATED", "Sign in again.");
  const sessionId = actor.sessionId;
  try {
    await throttle(`unlock:${sessionId}`, UNLOCK_MAX_ATTEMPTS, 900);
  } catch (err) {
    if (!(err instanceof DomainError) || err.code !== "RATE_LIMITED") throw err;
    await prisma.session.deleteMany({ where: { id: sessionId } });
    await auditSafe({ actor: asAuditActor(actor), action: "auth.unlock", outcome: "DENIED", entityType: "User", entityId: actor.userId, details: { reason: "too_many_attempts", sessionRevoked: true } });
    throw new DomainError("UNAUTHENTICATED", "Too many incorrect attempts. You have been signed out — sign in again.");
  }
  const account = await prisma.account.findFirst({ where: { userId: actor.userId, providerId: "credential" } });
  const ok = !!account?.password && (await verifyPassword({ hash: account.password, password }));
  if (!ok) {
    await auditSafe({ actor: asAuditActor(actor), action: "auth.unlock", outcome: "FAILURE", entityType: "User", entityId: actor.userId });
    throw validationError("That password is not correct.", { password: ["Incorrect password"] });
  }
  await prisma.session.update({ where: { id: sessionId }, data: { lastActivityAt: new Date() } });
  await prisma.authThrottle.deleteMany({ where: { key: `unlock:${sessionId}` } });
  await audit({ actor: asAuditActor(actor), action: "auth.unlock", entityType: "User", entityId: actor.userId });
}

const roleSchema = z.enum(ROLES);
export const accessInput = z.object({
  roles: z.array(roleSchema).min(1, "Choose at least one role"),
  careScope: z.enum(["ASSIGNED", "DEPARTMENT", "HOSPITAL"]),
  departmentId: z.string().optional(),
  wardIds: z.array(z.string()).optional(),
  isClinician: z.union([z.literal("on"), z.literal("true"), z.literal("")]).optional(),
  title: z.string().trim().max(60).optional(),
});

function assertCanGrant(actor: StaffActor, roles: Role[]) {
  const privileged = roles.filter((r) => PRIVILEGED_ROLES.includes(r));
  if (privileged.length && !actor.roles.some((r) => PRIVILEGED_ROLES.includes(r))) {
    throw new DomainError("FORBIDDEN", "Only an administrator can grant the administrator role.");
  }
}

export const inviteInput = z
  .object({
    email: z.email("Enter a valid e-mail").transform((s) => s.toLowerCase()),
    displayName: z.string().trim().min(3, "Enter the name as it should appear").max(80),
  })
  .and(accessInput);

export async function inviteStaff(actor: StaffActor, raw: unknown) {
  await authorize(actor, "security.manage");
  requireStepUp(actor);
  const input = inviteInput.parse(raw);
  assertCanGrant(actor, input.roles);
  if (await prisma.user.findUnique({ where: { email: input.email } })) {
    throw validationError("An account with that e-mail already exists.", { email: ["Already in use"] });
  }
  const token = newToken();
  const inv = await prisma.$transaction(async (tx) => {
    await tx.staffInvitation.updateMany({ where: { email: input.email, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    const inv = await tx.staffInvitation.create({
      data: {
        email: input.email,
        displayName: input.displayName,
        title: input.title || null,
        roles: input.roles,
        careScope: input.careScope,
        departmentId: input.departmentId || null,
        isClinician: !!input.isClinician,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600_000),
        createdById: actor.userId,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "security.staff_invite", entityType: "StaffInvitation", entityId: inv.id, details: { roles: input.roles } }, tx);
    return inv;
  });
  const link = `${baseUrl()}/invite/staff/${token}`;
  let delivered = false;
  try {
    await deliverMessage({
      to: input.email,
      subject: "You have been invited to the staff portal",
      body: `Use this single-use link within ${INVITE_TTL_HOURS} hours to activate your account:\n${link}`,
      purpose: "staff_invite",
      ref: { entityType: "StaffInvitation", entityId: inv.id },
    });
    delivered = true;
  } catch {
    delivered = false;
  }
  return { invitationId: inv.id, link: isDevelopment || !delivered ? link : null, delivered };
}

export async function revokeStaffInvitation(actor: StaffActor, invitationId: string) {
  await authorize(actor, "security.manage");
  requireStepUp(actor);
  const n = await prisma.staffInvitation.updateMany({ where: { id: invitationId, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  if (n.count === 0) throw stateError("This invitation is no longer pending.");
  await audit({ actor: asAuditActor(actor), action: "security.invite_revoke", entityType: "StaffInvitation", entityId: invitationId });
}

type InvitationKind = "staff" | "patient";

export async function lookupInvitation(kind: InvitationKind, token: string) {
  const tokenHash = hashToken(token);
  const inv =
    kind === "staff"
      ? await prisma.staffInvitation.findUnique({ where: { tokenHash } })
      : await prisma.patientInvitation.findUnique({ where: { tokenHash }, include: { patient: { select: { firstName: true } } } });
  if (!inv || inv.usedAt || inv.revokedAt || inv.expiresAt < new Date()) return null;
  return inv;
}

async function createCredentialUser(tx: Prisma.TransactionClient, data: { email: string; name: string; kind: "STAFF" | "PATIENT"; password: string }) {
  const id = randomUUID();
  await tx.user.create({ data: { id, email: data.email, name: data.name, emailVerified: true, kind: data.kind } });
  await tx.account.create({
    data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hashPassword(data.password) },
  });
  return id;
}

/** Single-use: the invitation is claimed with a guarded update inside the same transaction that creates the account. */
export async function acceptStaffInvitation(token: string, raw: { password: string; confirm: string }, ip: string) {
  await throttle(`invite:${ip}`, 10, 900);
  const password = passwordSchema.parse(raw.password);
  if (raw.password !== raw.confirm) throw validationError("Passwords do not match.", { confirm: ["Does not match"] });
  const tokenHash = hashToken(token);
  try {
    return await prisma.$transaction(async (tx) => {
      const inv = await tx.staffInvitation.findUnique({ where: { tokenHash } });
      if (!inv) throw new DomainError("NOT_FOUND", "This invitation link is not valid.");
      const claimed = await tx.staffInvitation.updateMany({
        where: { id: inv.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) throw new DomainError("STATE", "This invitation has expired or was already used. Ask an administrator for a new one.");
      const userId = await createCredentialUser(tx, { email: inv.email, name: inv.displayName, kind: "STAFF", password });
      await tx.staffProfile.create({
        data: {
          userId,
          displayName: inv.displayName,
          title: inv.title,
          roles: inv.roles,
          careScope: inv.careScope,
          departmentId: inv.departmentId,
          isClinician: inv.isClinician,
        },
      });
      await tx.staffInvitation.update({ where: { id: inv.id }, data: { acceptedUserId: userId } });
      await audit({ actor: { userId, name: inv.displayName, kind: "STAFF" }, action: "security.invite_accept", entityType: "User", entityId: userId, details: { roles: inv.roles } }, tx);
      return { email: inv.email };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("An account with this e-mail already exists.");
    throw err;
  }
}

export async function acceptPatientInvitation(token: string, raw: { password: string; confirm: string; dateOfBirth: string }, ip: string) {
  await throttle(`invite:${ip}`, 10, 900);
  const password = passwordSchema.parse(raw.password);
  if (raw.password !== raw.confirm) throw validationError("Passwords do not match.", { confirm: ["Does not match"] });
  const tokenHash = hashToken(token);
  try {
    return await prisma.$transaction(async (tx) => {
      const inv = await tx.patientInvitation.findUnique({ where: { tokenHash }, include: { patient: true } });
      if (!inv) throw new DomainError("NOT_FOUND", "This invitation link is not valid.");
      // Second factor of identity: the date of birth on the verified record.
      if (inv.patient.dateOfBirth.toISOString().slice(0, 10) !== raw.dateOfBirth) {
        await auditSafe({ actor: null, action: "patient.invite_accept", outcome: "FAILURE", entityType: "PatientInvitation", entityId: inv.id, patientId: inv.patientId, details: { reason: "dob_mismatch" } });
        throw validationError("The details do not match our records.", { dateOfBirth: ["Does not match"] });
      }
      const claimed = await tx.patientInvitation.updateMany({
        where: { id: inv.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) throw new DomainError("STATE", "This invitation has expired or was already used. Please contact reception.");
      const userId = await createCredentialUser(tx, {
        email: inv.email,
        name: `${inv.patient.firstName} ${inv.patient.lastName}`,
        kind: "PATIENT",
        password,
      });
      await tx.patientAccount.create({ data: { patientId: inv.patientId, userId } });
      await audit({ actor: { userId, name: `${inv.patient.firstName} ${inv.patient.lastName}`, kind: "PATIENT" }, action: "patient.invite_accept", entityType: "User", entityId: userId, patientId: inv.patientId }, tx);
      return { email: inv.email };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new DomainError("STATE", "This patient record is already linked to a portal account.");
    throw err;
  }
}

export async function listStaff(actor: StaffActor, f: { q?: string; status?: string; role?: string }) {
  await authorize(actor, "security.manage");
  const where: Prisma.StaffProfileWhereInput = {};
  if (f.q?.trim()) where.OR = [{ displayName: { contains: f.q.trim(), mode: "insensitive" } }, { user: { email: { contains: f.q.trim(), mode: "insensitive" } } }];
  const status = enumParam(AccountStatus, f.status);
  if (status) where.user = { status };
  if (f.role && (ROLES as readonly string[]).includes(f.role)) where.roles = { has: f.role as Role };
  const [staff, invitations] = await Promise.all([
    prisma.staffProfile.findMany({
      where,
      orderBy: { displayName: "asc" },
      include: {
        department: { select: { name: true } },
        wards: { include: { ward: { select: { name: true } } } },
        user: { select: { email: true, status: true, twoFactorEnabled: true, _count: { select: { sessions: { where: { expiresAt: { gt: new Date() } } } } } } },
      },
    }),
    prisma.staffInvitation.findMany({ where: { usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } }),
  ]);
  return { staff, invitations };
}

export async function getStaffMember(actor: StaffActor, staffId: string) {
  await authorize(actor, "security.manage");
  const s = await prisma.staffProfile.findUnique({
    where: { id: staffId },
    include: {
      department: true,
      wards: true,
      user: { include: { sessions: { where: { expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } } } },
    },
  });
  if (!s) throw notFoundError("Staff member");
  return s;
}

export async function updateStaffAccess(actor: StaffActor, staffId: string, raw: unknown) {
  await authorize(actor, "security.manage", { entityType: "StaffProfile", entityId: staffId });
  const target = await prisma.staffProfile.findUnique({ where: { id: staffId }, include: { wards: true } });
  if (!target) throw notFoundError("Staff member");
  if (target.userId === actor.userId) {
    await auditSafe({ actor: asAuditActor(actor), action: "security.access_change", outcome: "DENIED", entityType: "StaffProfile", entityId: staffId, details: { reason: "self_change" } });
    throw new DomainError("FORBIDDEN", "You cannot change your own roles or permissions. Ask another administrator.");
  }
  requireStepUp(actor);
  const input = accessInput.parse(raw);
  assertCanGrant(actor, input.roles);
  // Removing ADMIN/SUPER_ADMIN from someone also requires a privileged role.
  if (
    target.roles.some((r) => PRIVILEGED_ROLES.includes(r as Role)) &&
    !input.roles.some((r) => PRIVILEGED_ROLES.includes(r)) &&
    !actor.roles.some((r) => PRIVILEGED_ROLES.includes(r))
  ) {
    throw new DomainError("FORBIDDEN", "Only an administrator can remove the administrator role.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.staffProfile.update({
      where: { id: staffId },
      data: {
        roles: input.roles,
        careScope: input.careScope,
        departmentId: input.departmentId || null,
        isClinician: !!input.isClinician,
        title: input.title || null,
      },
    });
    await tx.staffWard.deleteMany({ where: { staffId } });
    if (input.wardIds?.length) await tx.staffWard.createMany({ data: input.wardIds.map((wardId) => ({ staffId, wardId })) });
    await audit(
      {
        actor: asAuditActor(actor),
        action: "security.access_change",
        entityType: "StaffProfile",
        entityId: staffId,
        details: {
          rolesBefore: target.roles,
          rolesAfter: input.roles,
          scopeBefore: target.careScope,
          scopeAfter: input.careScope,
          wardsAfter: input.wardIds ?? [],
        },
      },
      tx,
    );
  });
  // Roles are re-read from the database on every request, so the change applies
  // to the user's existing sessions immediately.
}

export async function setStaffStatus(actor: StaffActor, staffId: string, status: "ACTIVE" | "DISABLED") {
  await authorize(actor, "security.manage", { entityType: "StaffProfile", entityId: staffId });
  const target = await prisma.staffProfile.findUnique({ where: { id: staffId } });
  if (!target) throw notFoundError("Staff member");
  if (target.userId === actor.userId) throw new DomainError("FORBIDDEN", "You cannot disable your own account.");
  requireStepUp(actor);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.userId }, data: { status, disabledAt: status === "DISABLED" ? new Date() : null } });
    let revoked = 0;
    if (status === "DISABLED") revoked = (await tx.session.deleteMany({ where: { userId: target.userId } })).count;
    await audit({ actor: asAuditActor(actor), action: status === "DISABLED" ? "security.account_disable" : "security.account_enable", entityType: "User", entityId: target.userId, details: { sessionsRevoked: revoked } }, tx);
  });
}

export async function resetStaffMfa(actor: StaffActor, staffId: string) {
  await authorize(actor, "security.manage", { entityType: "StaffProfile", entityId: staffId });
  const target = await prisma.staffProfile.findUnique({ where: { id: staffId } });
  if (!target) throw notFoundError("Staff member");
  if (target.userId === actor.userId) throw new DomainError("FORBIDDEN", "Use your own account page to manage your two-step verification.");
  requireStepUp(actor);
  await prisma.$transaction(async (tx) => {
    await tx.twoFactor.deleteMany({ where: { userId: target.userId } });
    await tx.user.update({ where: { id: target.userId }, data: { twoFactorEnabled: false } });
    await tx.session.deleteMany({ where: { userId: target.userId } });
    await audit({ actor: asAuditActor(actor), action: "security.mfa_reset", entityType: "User", entityId: target.userId }, tx);
  });
}

export async function listActiveSessions(actor: StaffActor) {
  await authorize(actor, "security.manage");
  return prisma.session.findMany({
    where: { expiresAt: { gt: new Date() } },
    orderBy: { updatedAt: "desc" },
    include: { user: { select: { id: true, name: true, email: true, kind: true, status: true } } },
    take: 200,
  });
}

export async function revokeSession(actor: StaffActor, sessionId: string) {
  await authorize(actor, "security.manage", { entityType: "Session", entityId: sessionId });
  const s = await prisma.session.findUnique({ where: { id: sessionId } });
  if (!s) throw notFoundError("Session");
  requireStepUp(actor);
  await prisma.session.delete({ where: { id: sessionId } });
  await audit({ actor: asAuditActor(actor), action: "security.session_revoke", entityType: "User", entityId: s.userId, details: { session: sessionId.slice(0, 8) } });
}

export type AuditFilters = { q?: string; action?: string; outcome?: string; actor?: string; page?: number };

export async function listAuditEvents(actor: StaffActor, f: AuditFilters) {
  await authorize(actor, "audit.view");
  const where: Prisma.AuditEventWhereInput = {};
  if (f.action) where.action = { startsWith: f.action };
  const outcome = enumParam(AuditOutcome, f.outcome);
  if (outcome) where.outcome = outcome;
  if (f.actor) where.actorName = { contains: f.actor, mode: "insensitive" };
  if (f.q?.trim()) where.OR = [{ entityId: f.q.trim() }, { patientId: f.q.trim() }, { actorUserId: f.q.trim() }];
  const page = Math.max(1, f.page ?? 1);
  const [total, rows] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * 50, take: 50 }),
  ]);
  await audit({ actor: asAuditActor(actor), action: "audit.view", details: { page } });
  return { total, page, pageSize: 50, rows };
}

export { PAGE_SIZE };
