import { ShieldCheck } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { staffMfaRequired } from "@/server/env";
import { one, type SP } from "@/server/page";
import { ROLE_LABELS } from "@/lib/permissions";
import { Card, DL, Notice, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton, TextField } from "@/components/forms";
import { MfaEnrol } from "@/components/mfa-enrol";
import { changePasswordAction, confirmMfaEnrolmentAction, startMfaEnrolmentAction } from "@/app/actions/auth";

export const metadata = { title: "My account" };

export default async function AccountSecurity({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(undefined, { allowWithoutMfa: true });
  const sp = await searchParams;
  const mustEnrol = one(sp.mfa) === "required" || (staffMfaRequired() && !actor.mfaEnabled);
  return (
    <>
      <PageHeader title="My account" subtitle={actor.email} />
      {mustEnrol && !actor.mfaEnabled && (
        <div className="mb-4"><Notice tone="attention" title="Two-step verification required">Staff accounts must use two-step verification before opening any patient information.</Notice></div>
      )}
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
        <Card title="Two-step verification">
          {actor.mfaEnabled ? (
            <p className="flex items-center gap-2 text-sm text-spruce-800"><ShieldCheck className="size-4" aria-hidden /> On. You will be asked for a code from your authenticator app when you sign in.</p>
          ) : (
            <MfaEnrol start={startMfaEnrolmentAction} confirm={confirmMfaEnrolmentAction} />
          )}
        </Card>
        <Card title="Change password" description="Other sessions are signed out when you change it.">
          <ActionForm action={changePasswordAction} className="space-y-3" resetOnSuccess>
            <TextField name="currentPassword" type="password" label="Current password" autoComplete="current-password" required />
            <TextField name="newPassword" type="password" label="New password" autoComplete="new-password" hint="At least 10 characters with letters and a number." required />
            <TextField name="confirm" type="password" label="Confirm new password" autoComplete="new-password" required />
            <SubmitButton>Change password</SubmitButton>
          </ActionForm>
        </Card>
        <Card title="Access">
          <DL cols={1} items={[["Roles", actor.roles.map((r) => ROLE_LABELS[r]).join(", ")], ["Record scope", actor.careScope.toLowerCase()]]} />
          <p className="mt-3 text-xs text-muted">Roles are managed by an administrator. You cannot change your own access.</p>
        </Card>
      </div>
    </>
  );
}
