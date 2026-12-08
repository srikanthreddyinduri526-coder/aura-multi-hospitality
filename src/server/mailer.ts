import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "./db";
import { appEnv } from "./env";
import { auditSafe } from "./audit";
import { mailConfig, type MailConfig } from "@/lib/runtime-config";

export type MailPurpose = "staff_invite" | "patient_invite" | "password_reset";

export type OutboundMessage = {
  to: string;
  subject: string;
  /** Plain text. May contain a single-use link, so it is never logged or audited. */
  body: string;
  purpose: MailPurpose;
  /** What the message is about, for the audit trail on failure. */
  ref?: { entityType: string; entityId: string };
};

export class MailDeliveryError extends Error {
  constructor(public reason: string) {
    super("The e-mail could not be delivered.");
    this.name = "MailDeliveryError";
  }
}

let cached: { key: string; transporter: Transporter } | null = null;

function smtpTransport(cfg: Extract<MailConfig, { transport: "smtp" }>): Transporter {
  const key = JSON.stringify({ ...cfg, password: cfg.password ? "set" : "" });
  if (cached?.key === key) return cached.transporter;
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: cfg.requireTls,
    auth: cfg.user ? { user: cfg.user, pass: cfg.password } : undefined,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    connectionTimeout: cfg.timeoutMs,
    greetingTimeout: cfg.timeoutMs,
    socketTimeout: cfg.timeoutMs,
    // Messages are plain text built by the app: never read files or URLs.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  cached = { key, transporter };
  return transporter;
}

/**
 * Sends an invitation or password-reset message.
 *
 * - MAIL_TRANSPORT=outbox (development and test only) stores the message in the
 *   DevOutbox table, shown at /dev/outbox; nothing leaves the machine.
 * - MAIL_TRANSPORT=smtp sends through the configured relay (TLS required in production).
 *
 * A failure is audited with the purpose and an error code only, never the link or
 * message body, and re-thrown as MailDeliveryError for the caller to handle.
 */
export async function deliverMessage(msg: OutboundMessage): Promise<"outbox" | "smtp"> {
  const cfg = mailConfig(process.env, appEnv);
  try {
    if (cfg.transport === "outbox") {
      await prisma.devOutbox.create({ data: { to: msg.to, subject: msg.subject, body: msg.body } });
      return "outbox";
    }
    await smtpTransport(cfg).sendMail({ from: cfg.from, to: msg.to, subject: msg.subject, text: msg.body });
    return "smtp";
  } catch (err) {
    const reason = errorCode(err);
    console.warn(JSON.stringify({ event: "mail.delivery_failed", purpose: msg.purpose, transport: cfg.transport, reason }));
    await auditSafe({
      actor: null,
      action: "mail.delivery_failed",
      outcome: "FAILURE",
      entityType: msg.ref?.entityType,
      entityId: msg.ref?.entityId,
      details: { purpose: msg.purpose, transport: cfg.transport, reason },
    });
    throw new MailDeliveryError(reason);
  }
}

/** A short machine-readable reason; SMTP error text can echo addresses, so it is not kept. */
function errorCode(err: unknown): string {
  const e = err as { code?: unknown; responseCode?: unknown; name?: unknown };
  const parts = [typeof e?.code === "string" ? e.code : null, typeof e?.responseCode === "number" ? `SMTP ${e.responseCode}` : null].filter(Boolean);
  return (parts.join(" ") || (typeof e?.name === "string" ? e.name : "Error")).slice(0, 60);
}

/** Test hook: forget the cached SMTP transport after configuration changes. */
export function resetMailTransportForTests() {
  cached?.transporter.close();
  cached = null;
}
