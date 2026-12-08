"use client";

import { ActionForm, SubmitButton, TextField, type ActionResult } from "./forms";

export function ForgotForm({ action }: { action: (fd: FormData) => Promise<ActionResult> }) {
  return (
    <ActionForm action={action} className="space-y-4">
      <TextField name="email" type="email" label="E-mail" autoComplete="username" required />
      <SubmitButton className="w-full" pendingLabel="Sending…">Send reset link</SubmitButton>
    </ActionForm>
  );
}

export function ResetForm({ action, token }: { action: (fd: FormData) => Promise<ActionResult>; token: string }) {
  return (
    <ActionForm action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <TextField name="password" type="password" label="New password" autoComplete="new-password" hint="At least 10 characters with letters and a number." required />
      <TextField name="confirm" type="password" label="Confirm new password" autoComplete="new-password" required />
      <SubmitButton className="w-full">Change password</SubmitButton>
    </ActionForm>
  );
}

export function InviteForm({ action, patient }: { action: (fd: FormData) => Promise<ActionResult>; patient?: boolean }) {
  return (
    <ActionForm action={action} className="space-y-4">
      {patient && <TextField name="dateOfBirth" type="date" label="Your date of birth" hint="We check this against your hospital record." required />}
      <TextField name="password" type="password" label="Choose a password" autoComplete="new-password" hint="At least 10 characters with letters and a number." required />
      <TextField name="confirm" type="password" label="Confirm password" autoComplete="new-password" required />
      <SubmitButton className="w-full" size="lg" pendingLabel="Creating account…">Create account</SubmitButton>
    </ActionForm>
  );
}
