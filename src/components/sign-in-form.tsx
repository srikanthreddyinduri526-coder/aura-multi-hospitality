"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionForm, SubmitButton, TextField, type ActionResult } from "./forms";

export function SignInForm({
  portal,
  signIn,
  verify,
}: {
  portal: "staff" | "patient";
  signIn: (fd: FormData) => Promise<ActionResult>;
  verify?: (fd: FormData) => Promise<ActionResult>;
}) {
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [method, setMethod] = useState<"totp" | "backup">("totp");

  if (step === "mfa" && verify) {
    return (
      <ActionForm action={verify} className="space-y-4" aria-label="Two-step verification">
        <input type="hidden" name="method" value={method} />
        <p className="text-sm text-ink-soft">
          {method === "totp" ? "Enter the 6-digit code from your authenticator app." : "Enter one of your single-use backup codes."}
        </p>
        <TextField
          name="code"
          label={method === "totp" ? "Verification code" : "Backup code"}
          inputMode={method === "totp" ? "numeric" : "text"}
          autoComplete="one-time-code"
          autoFocus
          required
        />
        <SubmitButton className="w-full" pendingLabel="Checking…">
          Verify
        </SubmitButton>
        <button type="button" className="w-full text-sm text-spruce-700 hover:underline" onClick={() => setMethod(method === "totp" ? "backup" : "totp")}>
          {method === "totp" ? "Use a backup code instead" : "Use the authenticator app instead"}
        </button>
      </ActionForm>
    );
  }

  return (
    <ActionForm
      action={async (fd) => {
        const res = await signIn(fd);
        if (res.ok && (res.data as { mfa?: boolean } | undefined)?.mfa) setStep("mfa");
        return res;
      }}
      className="space-y-4"
      aria-label={`${portal === "staff" ? "Staff" : "Patient"} sign in`}
      showSuccess={false}
    >
      <TextField name="email" type="email" label="E-mail" autoComplete="username" required autoFocus />
      <TextField name="password" type="password" label="Password" autoComplete="current-password" required />
      <SubmitButton className="w-full" size="lg" pendingLabel="Signing in…">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm">
        <Link href={`/forgot-password?portal=${portal}`} className="text-spruce-700 hover:underline">
          Forgot your password?
        </Link>
      </p>
    </ActionForm>
  );
}
