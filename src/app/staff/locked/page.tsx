import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { ActionForm, SubmitButton, TextField } from "@/components/forms";
import { signOutAction, unlockSessionAction } from "@/app/actions/auth";
import { currentStaffSession, safeStaffPath } from "@/server/actor";
import { staffIdleTimeoutMs } from "@/server/env";
import type { SP } from "@/server/page";

export const metadata: Metadata = { title: "Session locked" };

/**
 * Shown when a staff session has been idle for longer than the configured limit.
 * The page itself does not count as activity, and it renders no patient data.
 */
export default async function LockedPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const next = safeStaffPath(typeof sp.next === "string" ? sp.next : null);
  const state = await currentStaffSession();
  if (!state) redirect("/staff/sign-in");
  if (!state.locked) redirect(next);
  const minutes = Math.round(staffIdleTimeoutMs() / 60_000);
  return (
    <AuthShell
      title="Session locked"
      subtitle={`No activity for ${minutes} minutes, so this workstation was locked to protect patient information.`}
      footer="Not you? Sign out and sign in with your own account."
    >
      <p className="mb-4 flex items-center gap-2 rounded-md border border-line bg-stone-50 px-3 py-2 text-sm">
        <Lock className="size-4 text-spruce-700" aria-hidden />
        <span>
          Signed in as <strong>{state.actor.name}</strong>
        </span>
      </p>
      <ActionForm action={unlockSessionAction} className="space-y-4" showSuccess={false}>
        <input type="hidden" name="next" value={next} />
        <TextField name="password" type="password" label="Password" autoComplete="current-password" required autoFocus />
        <SubmitButton className="w-full">Unlock</SubmitButton>
      </ActionForm>
      <form action={signOutAction} className="mt-3">
        <input type="hidden" name="portal" value="staff" />
        <button type="submit" className="w-full rounded-md px-3 py-2 text-sm text-ink-soft underline-offset-2 hover:underline">
          Sign out
        </button>
      </form>
    </AuthShell>
  );
}
