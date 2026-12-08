import { hasFreshStepUp, requireStaff, STEP_UP_WINDOW_MS } from "@/server/actor";
import { listActiveSessions } from "@/server/services/security";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, formatTime } from "@/lib/format";
import { Card, EmptyState, PageHeader, Pill, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionButton } from "@/components/forms";
import { StepUpCard } from "@/components/step-up";
import { revokeSessionAction } from "../../../actions/admin";

export const metadata = { title: "Active sessions" };

export default async function Sessions() {
  const actor = await requireStaff("security.manage");
  const [rows, loc] = await Promise.all([load(() => listActiveSessions(actor)), getLocale()]);
  const fresh = hasFreshStepUp(actor) && actor.stepUpAt ? formatTime(new Date(actor.stepUpAt.getTime() + STEP_UP_WINDOW_MS), loc) : null;
  return (
    <>
      <PageHeader back={{ href: "/staff/security", label: "Security & access" }} title="Active sessions" subtitle="Staff and patient sign-ins that have not expired. Revoking takes effect on the next request." />
      <StepUpCard freshUntil={fresh} />
      <Card bodyClassName="p-0">
        {rows.length === 0 ? <EmptyState title="No active sessions" /> : (
          <Table caption="Active sessions">
            <thead><tr><Th>User</Th><Th>Kind</Th><Th>Started</Th><Th>Last active</Th><Th>Expires</Th><Th>IP</Th><Th><span className="sr-only">Revoke</span></Th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <Td>{s.user.name}<div className="text-xs text-muted">{s.user.email}</div></Td>
                  <Td><Pill tone={s.user.kind === "STAFF" ? "info" : "neutral"}>{s.user.kind === "STAFF" ? "Staff" : "Patient"}</Pill>{s.user.status === "DISABLED" && <StatusBadge status="DISABLED" kind="acct" />}</Td>
                  <Td>{formatDateTime(s.createdAt, loc)}</Td>
                  <Td>{formatDateTime(s.updatedAt, loc)}</Td>
                  <Td>{formatDateTime(s.expiresAt, loc)}</Td>
                  <Td className="id-mono text-xs">{s.ipAddress ?? "—"}</Td>
                  <Td className="text-right">{s.id === actor.sessionId ? <span className="text-xs text-muted">this session</span> : <ActionButton action={revokeSessionAction.bind(null, s.id)} variant="ghost" confirmMessage="Sign this session out?">Revoke</ActionButton>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
