import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { idleDeadline, isIdleExpired, loadStaffActor, safeStaffPath, touchStaffActivity } from "@/server/actor";
import { unlockStaffSession, UNLOCK_MAX_ATTEMPTS } from "@/server/services/security";
import { staffIdleTimeoutMs } from "@/server/env";
import { expectDomainError, prisma } from "./support/fixtures";
import { DEMO_PASSWORD_FOR_TESTS } from "./support/constants";

async function sessionFor(email: string, idleMinutes: number) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const id = `idle-${randomUUID()}`;
  await prisma.session.create({
    data: {
      id,
      token: randomUUID(),
      userId: user.id,
      expiresAt: new Date(Date.now() + 8 * 3600_000),
      lastActivityAt: new Date(Date.now() - idleMinutes * 60_000),
    },
  });
  const actor = (await loadStaffActor(user.id, { id, stepUpAt: null }))!;
  return { id, actor };
}

const lastActivity = async (id: string) => (await prisma.session.findUniqueOrThrow({ where: { id } })).lastActivityAt;

describe("staff idle-session expiry", () => {
  it("defaults to 15 minutes", () => {
    expect(staffIdleTimeoutMs()).toBe(15 * 60_000);
  });

  it("a session locks exactly at the idle deadline", () => {
    const t = new Date("2026-12-08T10:00:00Z");
    expect(idleDeadline(t).toISOString()).toBe("2026-12-08T10:15:00.000Z");
    expect(isIdleExpired(t, t.getTime() + 14 * 60_000 + 59_000)).toBe(false);
    expect(isIdleExpired(t, t.getTime() + 15 * 60_000)).toBe(true);
  });

  it("activity extends an active session", async () => {
    const { id } = await sessionFor("reception@riverbend.test", 5);
    const before = await lastActivity(id);
    await touchStaffActivity(id);
    expect((await lastActivity(id)).getTime()).toBeGreaterThan(before.getTime());
  });

  it("frequent activity is written at most every 30 seconds", async () => {
    const { id } = await sessionFor("reception@riverbend.test", 0);
    const before = await lastActivity(id);
    await touchStaffActivity(id);
    expect((await lastActivity(id)).getTime()).toBe(before.getTime());
  });

  it("nothing can extend a session that has already locked (no background keep-alive)", async () => {
    const { id } = await sessionFor("reception@riverbend.test", 16);
    const before = await lastActivity(id);
    for (let i = 0; i < 3; i++) await touchStaffActivity(id);
    expect((await lastActivity(id)).getTime()).toBe(before.getTime());
    expect(isIdleExpired(before)).toBe(true);
  });

  it("unlocking needs the session owner's password and is audited", async () => {
    const { id, actor } = await sessionFor("cashier@riverbend.test", 20);
    await expectDomainError(unlockStaffSession(actor, "wrong-password-1"), "VALIDATION");
    expect(isIdleExpired(await lastActivity(id))).toBe(true);
    await unlockStaffSession(actor, DEMO_PASSWORD_FOR_TESTS);
    expect(isIdleExpired(await lastActivity(id))).toBe(false);
    const events = await prisma.auditEvent.findMany({ where: { actorUserId: actor.userId, action: "auth.unlock" }, orderBy: { id: "asc" } });
    expect(events.map((e) => e.outcome).slice(-2)).toEqual(["FAILURE", "SUCCESS"]);
  });

  it("too many wrong passwords end the session entirely", async () => {
    const { id, actor } = await sessionFor("pharmacy@riverbend.test", 20);
    for (let i = 0; i < UNLOCK_MAX_ATTEMPTS; i++) await expectDomainError(unlockStaffSession(actor, `wrong-${i}-pass`), "VALIDATION");
    await expectDomainError(unlockStaffSession(actor, DEMO_PASSWORD_FOR_TESTS), "UNAUTHENTICATED");
    expect(await prisma.session.findUnique({ where: { id } })).toBeNull();
  });

  it("the return path after unlocking stays inside the staff portal", () => {
    expect(safeStaffPath("/staff/patients?q=anita")).toBe("/staff/patients?q=anita");
    expect(safeStaffPath("/staff")).toBe("/staff");
    for (const bad of ["https://evil.test/staff", "//evil.test", "/staff//evil.test", "/patient", "/staffx", "/staff/locked?next=/staff", "/staff\\evil", null]) {
      expect(safeStaffPath(bad)).toBe("/staff");
    }
  });
});
