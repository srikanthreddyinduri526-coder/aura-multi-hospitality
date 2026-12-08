import Link from "next/link";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { hasFreshStepUp, requireStaff, STEP_UP_WINDOW_MS } from "@/server/actor";
import { prisma } from "@/server/db";
import { listStaff } from "@/server/services/security";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDateTime, formatTime } from "@/lib/format";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/permissions";
import { Card, EmptyState, FilterBar, FilterField, LinkButton, PageHeader, Pill, StatusBadge, Table, Td, Th, inputClass, selectClass } from "@/components/ui";
import { ActionButton, ActionForm, SubmitButton, TextField } from "@/components/forms";
import { StepUpCard } from "@/components/step-up";
import { AccessFields } from "@/components/access-fields";
import { inviteStaffAction, revokeInviteAction } from "../../actions/admin";

export const metadata = { title: "Security & access" };

export default async function Security({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("security.manage");
  const sp = await searchParams;
  const f = { q: one(sp.q) ?? "", status: one(sp.status) ?? "", role: one(sp.role) ?? "" };
  const [{ staff, invitations }, loc, departments] = await Promise.all([
    load(() => listStaff(actor, f)),
    getLocale(),
    prisma.department.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const fresh = hasFreshStepUp(actor) && actor.stepUpAt ? formatTime(new Date(actor.stepUpAt.getTime() + STEP_UP_WINDOW_MS), loc) : null;
  return (
    <>
      <PageHeader
        title="Security & access"
        subtitle="Staff accounts, roles and invitations. Changes apply to open sessions immediately."
        actions={<><LinkButton href="/staff/security/sessions">Active sessions</LinkButton><LinkButton href="/staff/security/audit">Audit log</LinkButton></>}
      />
      <StepUpCard freshUntil={fresh} />
      <FilterBar action="/staff/security" resetHref="/staff/security">
        <FilterField label="Search"><input name="q" defaultValue={f.q} placeholder="Name or e-mail" className={inputClass + " w-56"} /></FilterField>
        <FilterField label="Role">
          <select name="role" defaultValue={f.role} className={selectClass}>
            <option value="">Any</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </FilterField>
        <FilterField label="Status">
          <select name="status" defaultValue={f.status} className={selectClass}>
            <option value="">Any</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
          </select>
        </FilterField>
      </FilterBar>
      <Card title={`Staff (${staff.length})`} bodyClassName="p-0" className="mb-4">
        {staff.length === 0 ? <EmptyState title="No staff match" /> : (
          <Table caption="Staff accounts">
            <thead><tr><Th>Name</Th><Th>Roles</Th><Th>Scope</Th><Th>Two-step</Th><Th>Sessions</Th><Th>Status</Th><Th><span className="sr-only">Manage</span></Th></tr></thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id} className="hover:bg-spruce-50/40">
                  <Td><Link href={`/staff/security/staff/${s.id}`} className="font-medium hover:underline">{s.displayName}</Link><div className="text-xs text-muted">{s.user.email}{s.userId === actor.userId && " · you"}</div></Td>
                  <Td className="max-w-64">{(s.roles as Role[]).map((r) => ROLE_LABELS[r]).join(", ")}</Td>
                  <Td className="text-xs">{s.careScope.toLowerCase()}{s.department && ` · ${s.department.name}`}{s.wards.length > 0 && ` · wards: ${s.wards.map((w) => w.ward.name).join(", ")}`}</Td>
                  <Td>{s.user.twoFactorEnabled ? <Pill tone="success" icon={ShieldCheck}>On</Pill> : <Pill tone="attention" icon={ShieldAlert}>Not set up</Pill>}</Td>
                  <Td className="tabular-nums">{s.user._count.sessions}</Td>
                  <Td><StatusBadge status={s.user.status} kind="acct" /></Td>
                  <Td className="text-right"><Link href={`/staff/security/staff/${s.id}`} className="text-sm font-medium text-spruce-700 hover:underline">Manage</Link></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Invite a staff member" description="Sends a single-use link valid for 72 hours. Requires the confirmation above.">
          <ActionForm action={inviteStaffAction} className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <TextField name="displayName" label="Full name" required />
            <TextField name="email" type="email" label="Work e-mail" required />
            <AccessFields departments={departments.map((d) => ({ value: d.id, label: d.name }))} canGrantAdmin={actor.roles.includes("ADMIN")} />
            <div className="sm:col-span-2"><SubmitButton>Send invitation</SubmitButton></div>
          </ActionForm>
        </Card>
        <Card title={`Pending invitations (${invitations.length})`} bodyClassName="p-0">
          {invitations.length === 0 ? <p className="p-4 text-sm text-ink-soft">None pending.</p> : (
            <ul className="divide-y divide-line">
              {invitations.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                  <div>
                    <span className="font-medium">{i.displayName}</span> <span className="text-xs text-muted">{i.email}</span>
                    <div className="text-xs text-muted">{(i.roles as Role[]).map((r) => ROLE_LABELS[r]).join(", ")} · expires {formatDateTime(i.expiresAt, loc)}</div>
                  </div>
                  <ActionButton action={revokeInviteAction.bind(null, i.id)} variant="ghost" confirmMessage="Revoke this invitation?">Revoke</ActionButton>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
