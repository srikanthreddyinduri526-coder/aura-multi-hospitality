"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { ActionForm, SubmitButton, TextField, type ActionResult } from "./forms";
import { buttonClass, inputClass } from "./ui";

type Act = (fd: FormData) => Promise<ActionResult>;
type Enrol = { svg: string; secret: string; backupCodes: string[] };

/** Two-step enrolment: password → QR code + backup codes → confirm a 6-digit code. */
export function MfaEnrol({ start, confirm }: { start: Act; confirm: Act }) {
  const [data, setData] = useState<Enrol | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!data) {
    return (
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          setError(null);
          startTransition(async () => {
            const res = await start(fd);
            if (res.ok) setData(res.data as Enrol);
            else setError(res.error);
          });
        }}
      >
        <div className="min-w-64">
          <label htmlFor="mfa-pw" className="mb-1 block text-[0.8rem] font-medium text-ink-soft">Confirm your password</label>
          <input id="mfa-pw" name="password" type="password" autoComplete="current-password" required className={inputClass} aria-invalid={error ? true : undefined} />
        </div>
        <button type="submit" disabled={pending} className={buttonClass("primary", "md")}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />} Set up two-step verification
        </button>
        {error && <p role="alert" className="w-full text-sm font-medium text-brick-700">{error}</p>}
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-3 pl-5 text-sm">
        <li>
          Scan this code with an authenticator app (any TOTP app).
          <div className="mt-2 inline-block rounded border border-line bg-white p-2" aria-label="QR code" dangerouslySetInnerHTML={{ __html: data.svg }} />
          <p className="mt-1 text-xs text-ink-soft">
            Can&apos;t scan? Enter this key: <code className="id-mono select-all break-all rounded bg-paper px-1">{data.secret}</code>
          </p>
        </li>
        <li>
          Store these one-time backup codes somewhere safe. Each works once if you lose your device. They will not be shown again.
          <ul className="mt-2 grid max-w-sm grid-cols-2 gap-1 rounded border border-line bg-paper p-2 font-mono text-sm">
            {data.backupCodes.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </li>
        <li>Enter the 6-digit code your app shows to finish.</li>
      </ol>
      <ActionForm action={confirm} className="flex flex-wrap items-end gap-2">
        <TextField name="code" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" required wrapperClassName="w-40" />
        <SubmitButton>Turn on</SubmitButton>
      </ActionForm>
    </div>
  );
}
