import { AuthShell } from "@/components/auth-shell";
import { InviteForm } from "@/components/simple-forms";
import { Notice } from "@/components/ui";
import { acceptPatientInviteAction } from "@/app/actions/auth";
import { lookupInvitation } from "@/server/services/security";

export const metadata = { title: "Create your patient account" };

export default async function PatientInvite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await lookupInvitation("patient", token);
  if (!inv) {
    return (
      <AuthShell tone="patient" title="Invitation not valid">
        <Notice tone="critical">This invitation has expired or was already used. Please contact reception for a new one.</Notice>
      </AuthShell>
    );
  }
  return (
    <AuthShell tone="patient" title="Create your patient account" subtitle={`Your sign-in e-mail will be ${inv.email}.`}>
      <InviteForm patient action={acceptPatientInviteAction.bind(null, token)} />
    </AuthShell>
  );
}
