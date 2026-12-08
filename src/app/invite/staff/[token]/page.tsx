import { AuthShell } from "@/components/auth-shell";
import { InviteForm } from "@/components/simple-forms";
import { Notice } from "@/components/ui";
import { acceptStaffInviteAction } from "@/app/actions/auth";
import { lookupInvitation } from "@/server/services/security";
import { ROLE_LABELS, type Role } from "@/lib/permissions";

export const metadata = { title: "Activate staff account" };

export default async function StaffInvite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await lookupInvitation("staff", token);
  if (!inv || !("roles" in inv)) {
    return (
      <AuthShell title="Invitation not valid">
        <Notice tone="critical">This invitation has expired, was revoked or was already used. Ask an administrator for a new one.</Notice>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={`Welcome, ${inv.displayName}`} subtitle={`Activate ${inv.email} — ${(inv.roles as Role[]).map((r) => ROLE_LABELS[r]).join(", ")}`}>
      <InviteForm action={acceptStaffInviteAction.bind(null, token)} />
    </AuthShell>
  );
}
