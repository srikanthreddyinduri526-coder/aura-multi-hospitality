import { hasFreshStepUp, requireStaff, STEP_UP_WINDOW_MS } from "@/server/actor";
import { prisma } from "@/server/db";
import { getStaffMember } from "@/server/services/security";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, formatTime } from "@/lib/format";
import { Card, DL, Notice, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionButton, ActionForm, SubmitButton } from "@/components/forms";
import { StepUpCard } from "@/components/step-up";
import { AccessFields } from "@/components/access-fields";
import { resetMfaAction, revokeSessionAction, setStaffStatusAction, updateAccessAction } from "../../../../actions/admin";

export const metadata = { title: "Staff member" };

export default async function StaffMember({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("security.manage");
  const { id } = await params;
  const [s, loc, departments, wards] = await Promise.all([
    load(() => getStaffMember(actor, id)),
    getLocale(),
    prisma.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.ward.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const self = s.userId === actor.userId;
  const fresh = hasFreshStepUp(actor) && actor.stepUpAt ? formatTime(new Date(actor.stepUpAt.getTime() + STEP_UP_WINDOW_MS), loc) : null;
  const disabled = s.user.status === "DISABLED";
  return (
    <>
      <PageHeader
        back={{ href: "/staff/security", label: "Security & access" }}
        title={s.displayName}
        subtitle={s.user.email}
        actions={<StatusBadge status={s.user.status} kind="acct" />}
      />
      {self ? (
        <div className="mb-4"><Notice tone="attention" title="This is your own account">You cannot change your own roles, disable yourself or reset your own two-step verification here. Ask another administrator.</Notice></div>
      ) : (
        <StepUpCard freshUntil={fresh} />
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Roles and access">
            {self ? (
              <DL cols={2} items={[["Roles", s.roles.join(", ")], ["Scope", s.careScope], ["Department", s.department?.name ?? "—"], ["Two-step verification", s.user.twoFactorEnabled ? "On" : "Not set up"]]} />
            ) : (
              <ActionForm action={updateAccessAction.bind(null, s.id)} className="grid gap-3 sm:grid-cols-2">
                <AccessFields
                  departments={departments.map((d) => ({ value: d.id, label: d.name }))}
                  wards={wards.map((w) => ({ value: w.id, label: w.name }))}
                  canGrantAdmin={actor.roles.includes("ADMIN")}
                  defaults={{ roles: s.roles, careScope: s.careScope, departmentId: s.departmentId, wardIds: s.wards.map((w) => w.wardId), isClinician: s.isClinician, title: s.title }}
                />
                <div className="sm:col-span-2"><SubmitButton>Save access</SubmitButton></div>
              </ActionForm>
            )}
          </Card>
          <Card title={`Active sessions (${s.user.sessions.length})`} bodyClassName="p-0">
            {s.user.sessions.length === 0 ? <p className="p-4 text-sm text-ink-soft">No active sessions.</p> : (
              <Table caption="Sessions">
                <thead><tr><Th>Started</Th><Th>Last active</Th><Th>IP</Th><Th>Device</Th><Th><span className="sr-only">Revoke</span></Th></tr></thead>
                <tbody>
                  {s.user.sessions.map((x) => (
                    <tr key={x.id}>
                      <Td>{formatDateTime(x.createdAt, loc)}</Td>
                      <Td>{formatDateTime(x.updatedAt, loc)}</Td>
                      <Td className="id-mono text-xs">{x.ipAddress ?? "—"}</Td>
                      <Td className="max-w-56 truncate text-xs" >{x.userAgent ?? "—"}</Td>
                      <Td className="text-right">{x.id === actor.sessionId ? <span className="text-xs text-muted">this session</span> : <ActionButton action={revokeSessionAction.bind(null, x.id)} variant="ghost" confirmMessage="Sign this session out?">Revoke</ActionButton>}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        {!self && (
          <div className="space-y-4">
            <Card title="Account status">
              <p className="mb-3 text-sm text-ink-soft">{disabled ? `Disabled ${formatDateTime(s.user.disabledAt, loc)}.` : "Disabling signs the person out everywhere at once."}</p>
              <ActionButton
                action={setStaffStatusAction.bind(null, s.id, disabled ? "ACTIVE" : "DISABLED")}
                variant={disabled ? "secondary" : "danger"}
                size="md"
                confirmMessage={disabled ? "Re-enable this account?" : "Disable this account and revoke all its sessions?"}
              >
                {disabled ? "Re-enable account" : "Disable account"}
              </ActionButton>
            </Card>
            <Card title="Two-step verification">
              <p className="mb-3 text-sm text-ink-soft">{s.user.twoFactorEnabled ? "Enabled. Reset only if the person has lost their device and backup codes." : "Not set up yet."}</p>
              {s.user.twoFactorEnabled && (
                <ActionButton action={resetMfaAction.bind(null, s.id)} variant="danger" confirmMessage="Reset two-step verification? The person is signed out and must enrol again.">Reset two-step verification</ActionButton>
              )}
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
