import net from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { hashPassword } from "better-auth/crypto";
import { auth } from "@/server/auth";
import { deliverMessage, MailDeliveryError, resetMailTransportForTests } from "@/server/mailer";
import * as sec from "@/server/services/security";
import { prisma, staff } from "./support/fixtures";
import { DEMO_PASSWORD_FOR_TESTS } from "./support/constants";

/** Minimal in-process SMTP server that records what it receives (no TLS offered). */
function fakeSmtp() {
  const messages: { from: string; to: string[]; data: string }[] = [];
  const server = net.createServer((sock) => {
    let buf = "";
    let inData = false;
    let cur = { from: "", to: [] as string[], data: "" };
    sock.write("220 fake.smtp.test ESMTP\r\n");
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      while (true) {
        if (inData) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end < 0) return;
          cur.data = buf.slice(0, end);
          buf = buf.slice(end + 5);
          inData = false;
          messages.push(cur);
          cur = { from: "", to: [], data: "" };
          sock.write("250 2.0.0 queued\r\n");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO") sock.write("250-fake.smtp.test\r\n250 8BITMIME\r\n");
        else if (cmd === "HELO") sock.write("250 fake.smtp.test\r\n");
        else if (cmd === "MAIL") {
          cur.from = line;
          sock.write("250 2.1.0 OK\r\n");
        } else if (cmd === "RCPT") {
          cur.to.push(line);
          sock.write("250 2.1.5 OK\r\n");
        } else if (cmd === "DATA") {
          inData = true;
          sock.write("354 go ahead\r\n");
        } else if (cmd === "QUIT") sock.end("221 bye\r\n");
        else if (cmd === "RSET" || cmd === "NOOP") sock.write("250 OK\r\n");
        else sock.write("502 not implemented\r\n");
      }
    });
    sock.on("error", () => {});
  });
  return {
    messages,
    listen: () => new Promise<number>((r) => server.listen(0, "127.0.0.1", () => r((server.address() as net.AddressInfo).port))),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

/** A port with nothing listening on it. */
async function closedPort(): Promise<number> {
  const s = net.createServer();
  const port = await new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as net.AddressInfo).port)));
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

function useSmtp(port: number, extra: Record<string, string> = {}) {
  vi.stubEnv("MAIL_TRANSPORT", "smtp");
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", String(port));
  vi.stubEnv("SMTP_TIMEOUT_MS", "3000");
  vi.stubEnv("MAIL_FROM", "Riverbend General Hospital <no-reply@riverbend.test>");
  for (const [k, v] of Object.entries(extra)) vi.stubEnv(k, v);
  resetMailTransportForTests();
}

const PATIENT = "vikram.singh@patient.test";
const smtp = fakeSmtp();
let smtpPort = 0;

beforeAll(async () => {
  smtpPort = await smtp.listen();
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetMailTransportForTests();
});
afterAll(async () => {
  await smtp.close();
  // Put the demo patient's password back for anything that signs in later.
  const user = await prisma.user.findUniqueOrThrow({ where: { email: PATIENT } });
  await prisma.account.updateMany({ where: { userId: user.id, providerId: "credential" }, data: { password: await hashPassword(DEMO_PASSWORD_FOR_TESTS) } });
});

async function latestResetToken(email: string): Promise<string> {
  const msg = await prisma.devOutbox.findFirstOrThrow({ where: { to: email, subject: "Reset your password" }, orderBy: { createdAt: "desc" } });
  return new URL(msg.body.match(/https?:\/\/\S+/)![0]).searchParams.get("token")!;
}

async function resetRows(userId: string) {
  return prisma.verification.count({ where: { value: userId, identifier: { startsWith: "reset-password:" } } });
}

describe("e-mail transport", () => {
  it("sends invitations through SMTP when configured", async () => {
    useSmtp(smtpPort);
    const admin = await staff("admin@riverbend.test", { steppedUp: true });
    const before = smtp.messages.length;
    const res = await sec.inviteStaff(admin, { email: `smtp.invite.${Date.now()}@riverbend.test`, displayName: "Synthetic Invitee", roles: ["RECEPTIONIST"], careScope: "HOSPITAL" });
    expect(res.delivered).toBe(true);
    expect(smtp.messages.length).toBe(before + 1);
    const msg = smtp.messages.at(-1)!;
    expect(msg.from).toContain("no-reply@riverbend.test");
    expect(msg.data).toMatch(/\/invite\/staff\/[A-Za-z0-9_-]+/);
  });

  it("a delivery failure is reported to the caller and audited without the link", async () => {
    useSmtp(await closedPort());
    const admin = await staff("admin@riverbend.test", { steppedUp: true });
    const res = await sec.inviteStaff(admin, { email: `smtp.down.${Date.now()}@riverbend.test`, displayName: "Synthetic Invitee", roles: ["RECEPTIONIST"], careScope: "HOSPITAL" });
    expect(res.delivered).toBe(false);
    // Staff get the link once so they can hand it over in person.
    expect(res.link).toMatch(/\/invite\/staff\//);
    const ev = await prisma.auditEvent.findFirstOrThrow({ where: { action: "mail.delivery_failed", entityId: res.invitationId } });
    expect(ev.outcome).toBe("FAILURE");
    const token = new URL(res.link!).pathname.split("/").pop()!;
    expect(JSON.stringify(ev.details)).not.toContain(token);
    expect(ev.details).toMatchObject({ purpose: "staff_invite", transport: "smtp" });
  });

  it("refuses to send in clear text when TLS is required but not offered", async () => {
    useSmtp(smtpPort, { SMTP_REQUIRE_TLS: "true" });
    const before = smtp.messages.length;
    await expect(deliverMessage({ to: "someone@riverbend.test", subject: "x", body: "secret link", purpose: "password_reset" })).rejects.toBeInstanceOf(MailDeliveryError);
    expect(smtp.messages.length).toBe(before);
  });

  it("a reset link that could not be delivered is withdrawn", async () => {
    useSmtp(await closedPort());
    const user = await prisma.user.findUniqueOrThrow({ where: { email: PATIENT } });
    await auth.api.requestPasswordReset({ body: { email: PATIENT, redirectTo: "/reset-password" } }).catch(() => {});
    expect(await resetRows(user.id)).toBe(0);
    expect(await prisma.auditEvent.count({ where: { action: "mail.delivery_failed", entityId: user.id } })).toBeGreaterThan(0);
  });
});

describe("password reset tokens", () => {
  it("an expired reset token is refused", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: PATIENT } });
    await auth.api.requestPasswordReset({ body: { email: PATIENT, redirectTo: "/reset-password" } });
    const token = await latestResetToken(PATIENT);
    await prisma.verification.updateMany({ where: { value: user.id, identifier: { startsWith: "reset-password:" } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(auth.api.resetPassword({ body: { token, newPassword: "Expired-pass-2026" } })).rejects.toThrow();
  });

  it("a reset token works once and revokes every existing session", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: PATIENT } });
    // two signed-in devices
    await auth.api.signInEmail({ body: { email: PATIENT, password: DEMO_PASSWORD_FOR_TESTS } });
    await auth.api.signInEmail({ body: { email: PATIENT, password: DEMO_PASSWORD_FOR_TESTS } });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBeGreaterThanOrEqual(2);

    await auth.api.requestPasswordReset({ body: { email: PATIENT, redirectTo: "/reset-password" } });
    const token = await latestResetToken(PATIENT);
    await auth.api.resetPassword({ body: { token, newPassword: "Fresh-pass-2026" } });

    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    // single use
    await expect(auth.api.resetPassword({ body: { token, newPassword: "Again-pass-2026" } })).rejects.toThrow();
    // old password no longer works, new one does
    await expect(auth.api.signInEmail({ body: { email: PATIENT, password: DEMO_PASSWORD_FOR_TESTS } })).rejects.toThrow();
    await expect(auth.api.signInEmail({ body: { email: PATIENT, password: "Fresh-pass-2026" } })).resolves.toBeTruthy();
    await prisma.session.deleteMany({ where: { userId: user.id } });
  });
});
