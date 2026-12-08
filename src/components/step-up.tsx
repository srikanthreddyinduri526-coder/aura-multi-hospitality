import { ShieldCheck } from "lucide-react";
import { ActionForm, SubmitButton, TextField } from "./forms";
import { stepUpAction } from "@/app/actions/auth";

/** Re-authentication gate shown above security changes. */
export function StepUpCard({ freshUntil }: { freshUntil: string | null }) {
  if (freshUntil) {
    return (
      <p className="no-print mb-4 flex items-center gap-2 rounded-md border border-spruce-200 bg-spruce-50 px-3 py-2 text-sm text-spruce-800">
        <ShieldCheck className="size-4" aria-hidden /> Identity confirmed — security changes are unlocked until {freshUntil}.
      </p>
    );
  }
  return (
    <div className="no-print mb-4 rounded-md border border-saffron-200 bg-saffron-50 px-4 py-3">
      <p className="mb-2 text-sm font-medium text-saffron-800">Confirm your password to unlock security changes for 10 minutes.</p>
      <ActionForm action={stepUpAction} className="flex flex-wrap items-end gap-2" resetOnSuccess>
        <TextField name="password" type="password" label="Your password" autoComplete="current-password" required wrapperClassName="min-w-64" />
        <SubmitButton size="sm">Confirm</SubmitButton>
      </ActionForm>
    </div>
  );
}
