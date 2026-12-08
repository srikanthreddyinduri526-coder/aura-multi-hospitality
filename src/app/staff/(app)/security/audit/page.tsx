import { requireStaff } from "@/server/actor";
import { listAuditEvents } from "@/server/services/security";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { formatDateTime } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, PageHeader, Pagination, StatusBadge, Table, Td, Th, inputClass, qs, selectClass } from "@/components/ui";

export const metadata = { title: "Audit log" };

export default async function AuditLog({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("audit.view");
  const sp = await searchParams;
  const f = { q: one(sp.q) ?? "", action: one(sp.action) ?? "", outcome: one(sp.outcome) ?? "", actor: one(sp.actor) ?? "" };
  const [data, loc] = await Promise.all([load(() => listAuditEvents(actor, { ...f, page: pageNum(sp.page) })), getLocale()]);
  return (
    <>
      <PageHeader title="Audit log" subtitle="Append-only record of sign-ins, record access, changes and denied attempts. Newest first." />
      <FilterBar action="/staff/security/audit" resetHref="/staff/security/audit">
        <FilterField label="Action starts with"><input name="action" defaultValue={f.action} placeholder="auth. / chart. / security." className={inputClass + " w-48"} /></FilterField>
        <FilterField label="Actor name"><input name="actor" defaultValue={f.actor} className={inputClass + " w-40"} /></FilterField>
        <FilterField label="Outcome">
          <select name="outcome" defaultValue={f.outcome} className={selectClass}>
            <option value="">Any</option>
            <option value="SUCCESS">Success</option>
            <option value="DENIED">Denied</option>
            <option value="FAILURE">Failed</option>
          </select>
        </FilterField>
        <FilterField label="Record / patient / user id"><input name="q" defaultValue={f.q} className={inputClass + " w-56"} /></FilterField>
      </FilterBar>
      <Card bodyClassName="p-0">
        {data.rows.length === 0 ? <EmptyState title="No events match" /> : (
          <Table caption="Audit events">
            <thead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Record</Th><Th>Patient</Th><Th>Outcome</Th><Th>IP</Th><Th>Details</Th></tr></thead>
            <tbody>
              {data.rows.map((e) => (
                <tr key={e.id.toString()} className="align-top">
                  <Td className="whitespace-nowrap text-xs">{formatDateTime(e.at, loc)}</Td>
                  <Td className="text-xs">{e.actorName ?? "—"}<div className="text-muted">{e.actorKind?.toLowerCase() ?? "anonymous"}</div></Td>
                  <Td className="id-mono text-xs">{e.action}</Td>
                  <Td className="text-xs">{e.entityType ?? "—"}{e.entityId && <div className="id-mono text-muted">{e.entityId.slice(0, 12)}</div>}</Td>
                  <Td className="id-mono text-xs">{e.patientId ? e.patientId.slice(0, 12) : "—"}</Td>
                  <Td><StatusBadge status={e.outcome} kind="audit" /></Td>
                  <Td className="id-mono text-xs">{e.ip ?? "—"}</Td>
                  <Td className="max-w-64 break-words text-xs text-ink-soft">{e.details ? JSON.stringify(e.details) : ""}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={(p) => qs("/staff/security/audit", { ...f, page: p })} />
    </>
  );
}
