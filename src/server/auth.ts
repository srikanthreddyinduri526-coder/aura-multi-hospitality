import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { twoFactor } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "./db";
import { baseUrl, isProduction } from "./env";
import { deliverMessage } from "./mailer";

export const APP_NAME = "Aura Multi Hospitality";

const secret = process.env.BETTER_AUTH_SECRET;
// Refuse to serve production traffic with a missing or guessable signing secret.
// (Skipped while `next build` collects page data, which needs no secret.)
if (isProduction && process.env.NEXT_PHASE !== "phase-production-build" && (!secret || secret.length < 32)) {
  throw new Error("BETTER_AUTH_SECRET must be set to at least 32 random characters in production.");
}

export const auth = betterAuth({
  appName: APP_NAME,
  baseURL: baseUrl(),
  secret,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    // Accounts are only created through single-use invitations.
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, token }) => {
      // Links go to our own reset page; Better Auth's HTTP handler is not mounted.
      const link = `${baseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
      try {
        await deliverMessage({
          to: user.email,
          subject: "Reset your password",
          body: `A password reset was requested for your account. This link expires in 1 hour and can be used once:\n${link}`,
          purpose: "password_reset",
          ref: { entityType: "User", entityId: user.id },
        });
      } catch (err) {
        // An undelivered link must not stay usable.
        await prisma.verification.deleteMany({ where: { identifier: `reset-password:${token}` } });
        throw err;
      }
    },
  },
  session: {
    expiresIn: 60 * 60 * 12, // one shift
    updateAge: 60 * 30,
    // No cookie cache: every request is checked against the session table, so a
    // revoked session or disabled account stops working immediately.
    cookieCache: { enabled: false },
  },
  advanced: {
    // Production cookies use the __Host- prefix (ASVS V3.3.3): the browser then
    // insists on Secure, Path=/ and no Domain, so no other host can set or read
    // them. Better Auth's own "__Secure-" prefix is turned off to avoid a double
    // prefix. Development over plain http keeps unprefixed names.
    cookiePrefix: isProduction ? "__Host-tessera" : "tessera",
    useSecureCookies: false,
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: isProduction, path: "/" },
  },
  rateLimit: { enabled: true, window: 60, max: 30 },
  plugins: [
    twoFactor({
      issuer: APP_NAME,
      backupCodeOptions: { amount: 10, length: 10 },
      accountLockout: { enabled: true, maxFailedAttempts: 8, durationSeconds: 900 },
    }),
    nextCookies(),
  ],
});
