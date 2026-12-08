import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { clinicianWorklist } from "@/server/services/clinical";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { ageFrom, formatDateTime, formatTime, minutesSince, sexShort } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionButton } from "@/components/forms";
import { startConsultationAction } from "../../actions/clinical";

export const metadata = { title: "My worklist" };

export default async function Worklist() {
  const actor = await requireStaff("chart.view");
  const [w, loc] = await Promise.all([load(() => clinicianWorklist(actor)), getLocale()]);
  const isDoctor = actor.perms.has("note.write");
  return (
    <>
      <PageHeader title="My worklist" subtitle={`${actor.name} · ${actor.careScope === "ASSIGNED" ? "patients assigned to you" : actor.careScope === "DEPARTMENT" ? "your department" : "whole hospital"}${actor.wardIds.length ? " and your wards" : ""}`} />
      <div className="space-y-4">
        {isDoctor && (
          <Card title={`Outpatients (${w.visits.length})`} bodyClassName="p-0">
            {w.visits.length === 0 ? <EmptyState title="No outpatients waiting for you" /> : (
              <Table caption="Outpatient queue">
                <thead><tr><Th>#</Th><Th>Patient</Th><Th>Reason</Th><Th>Arrived</Th><Th>Wait</Th><Th>Priority</Th><Th>Status</Th><Th>Next action</Th></tr></thead>
                <tbody>
                  {w.visits.map((v) => (
                    <tr key={v.id} className="hover:bg-spruce-50/40">
                      <Td className="font-semibold tabular-nums">{v.queueNumber}</Td>
                      <Td>
                        <Link href={`/staff/chart/${v.patient.id}?ctx=visit:${v.id}`} className="font-medium hover:underline">{v.patient.lastName.toUpperCase()}, {v.patient.firstName}</Link>
                        <div className="text-xs text-ink-soft"><IdText>{v.patient.mrn}</IdText> · {ageFrom(v.patient.dateOfBirth)} {sexShort(v.patient.sex)} · {v.department.name}</div>
                      </Td>
                      <Td className="max-w-56">{v.reason}</Td>
                      <Td className="tabular-nums">{formatTime(v.arrivedAt, loc)}</Td>
                      <Td className="tabular-nums">{v.status === "WAITING" ? `${minutesSince(v.arrivedAt)} min` : "—"}</Td>
                      <Td><StatusBadge status={v.priority} kind="prio" /></Td>
                      <Td><StatusBadge status={v.status} kind="visit" /></Td>
                      <Td className="whitespace-nowrap">
                        {v.status === "WAITING" ? (
                          <ActionButton action={startConsultationAction.bind(null, v.id)} variant="primary">Start consultation</ActionButton>
                        ) : (
                          <Link href={`/staff/chart/${v.patient.id}?ctx=visit:${v.id}`} className="text-sm font-medium text-spruce-700 hover:underline">Continue in chart</Link>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        )}
        <Card id="inpatients" title={`Inpatients (${w.admissions.length})`} bodyClassName="p-0">
          {w.admissions.length === 0 ? <EmptyState title="No inpatients in your care" /> : (
            <Table caption="Inpatients">
              <thead><tr><Th>Bed</Th><Th>Patient</Th><Th>Admission</Th><Th>Attending</Th><Th>Admitted</Th><Th>Discharge summary</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
              <tbody>
                {w.admissions.map((a) => {
                  const bed = a.bedAssignments[0]?.bed;
                  const ds = a.notes[0]?.status;
                  return (
                    <tr key={a.id} className="hover:bg-spruce-50/40">
                      <Td className="whitespace-nowrap">{bed ? <><span className="font-medium">{bed.label}</span><div className="text-xs text-ink-soft">{bed.room.ward.name}</div></> : "—"}</Td>
                      <Td>
                        <Link href={`/staff/chart/${a.patient.id}?ctx=adm:${a.id}`} className="font-medium hover:underline">{a.patient.lastName.toUpperCase()}, {a.patient.firstName}</Link>
                        <div className="text-xs text-ink-soft"><IdText>{a.patient.mrn}</IdText> · {ageFrom(a.patient.dateOfBirth)} {sexShort(a.patient.sex)}</div>
                      </Td>
                      <Td><IdText>{a.number}</IdText><div className="max-w-52 truncate text-xs text-ink-soft">{a.reason}</div></Td>
                      <Td>{a.attending.displayName}</Td>
                      <Td>{formatDateTime(a.admittedAt, loc)}</Td>
                      <Td>{ds ? <StatusBadge status={ds} kind="note" /> : <span className="text-xs text-muted">Not started</span>}</Td>
                      <Td className="text-right"><Link href={`/staff/chart/${a.patient.id}?ctx=adm:${a.id}`} className="text-sm font-medium text-spruce-700 hover:underline">Open chart</Link></Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card id="drafts" title={`My unsigned drafts (${w.drafts.length})`} bodyClassName="p-0">
            {w.drafts.length === 0 ? <EmptyState title="No drafts" /> : (
              <ul className="divide-y divide-line">
                {w.drafts.map((n) => (
                  <li key={n.id} className="flex items-center justify-between px-4 py-2 text-sm">
                    <Link href={`/staff/chart/${n.patient.id}/notes/${n.id}`} className="hover:underline">{n.patient.lastName.toUpperCase()}, {n.patient.firstName} — {n.type.replace("_", " ").toLowerCase()}</Link>
                    <span className="text-xs text-muted">{formatDateTime(n.updatedAt, loc)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card id="results" title="Results released to me (last 3 days)" bodyClassName="p-0">
            {w.pendingResults.length === 0 ? <EmptyState title="No new results" /> : (
              <ul className="divide-y divide-line">
                {w.pendingResults.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                    <Link href={`/staff/chart/${o.patient.id}?tab=orders`} className="hover:underline">{o.patient.lastName.toUpperCase()}, {o.patient.firstName} — {o.test.name}: <strong>{o.results[0]?.value} {o.results[0]?.unit}</strong></Link>
                    {o.results[0] && <StatusBadge status={o.results[0].flag} kind="flag" />}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
