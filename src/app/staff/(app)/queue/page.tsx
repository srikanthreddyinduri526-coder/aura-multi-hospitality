import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { listClinicians, listDepartments, listQueue } from "@/server/services/outpatient";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { ageFrom, formatTime, minutesSince, sexShort } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, LinkButton, PageHeader, StatusBadge, Table, Td, Th, inputClass, selectClass } from "@/components/ui";
import { AssignClinicianForm, ReasonForm } from "@/components/staff-forms";
import { assignClinicianAction, cancelVisitAction } from "../../actions/front";
import { UserPlus } from "lucide-react";

export const metadata = { title: "Outpatient queue" };

export default async function Queue({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("visit.manage");
  const sp = await searchParams;
  const f = { departmentId: one(sp.departmentId) ?? "", clinicianId: one(sp.clinicianId) ?? "", status: one(sp.status) ?? "", q: one(sp.q) ?? "" };
  const [rows, depts, clinicians, loc] = await Promise.all([load(() => listQueue(actor, f)), listDepartments({ clinicalOnly: true }), listClinicians(), getLocale()]);
  const highlight = one(sp.highlight);
  return (
    <>
      <PageHeader
        title="Outpatient queue"
        subtitle="Today's arrivals and anyone still waiting. Urgent and emergency patients are listed first."
        actions={<LinkButton href="/staff/patients" variant="primary" icon={UserPlus}>Walk-in: find or register patient</LinkButton>}
      />
      <Card bodyClassName="p-0">
        <FilterBar action="/staff/queue" resetHref="/staff/queue">
          <FilterField label="Patient"><input name="q" defaultValue={f.q} className={inputClass + " w-44"} placeholder="MRN or name" /></FilterField>
          <FilterField label="Status">
            <select name="status" defaultValue={f.status} className={selectClass + " w-40"}>
              <option value="">Any</option>
              <option value="WAITING">Waiting</option>
              <option value="IN_CONSULTATION">In consultation</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </FilterField>
          <FilterField label="Department">
            <select name="departmentId" defaultValue={f.departmentId} className={selectClass + " w-44"}>
              <option value="">Any</option>
              {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </FilterField>
          <FilterField label="Clinician">
            <select name="clinicianId" defaultValue={f.clinicianId} className={selectClass + " w-44"}>
              <option value="">Any</option>
              {clinicians.map((c) => <option key={c.id} value={c.id}>{c.displayName}</option>)}
            </select>
          </FilterField>
        </FilterBar>
        {rows.length === 0 ? <EmptyState title="Nobody in the queue" /> : (
          <Table caption="Outpatient queue">
            <thead>
              <tr><Th>#</Th><Th>Patient</Th><Th>Department</Th><Th>Arrived</Th><Th>Wait</Th><Th>Priority</Th><Th>Assigned clinician</Th><Th>Status</Th><Th>Next action</Th></tr>
            </thead>
            <tbody>
              {rows.map((v) => {
                const deptClin = clinicians.filter((c) => c.departmentId === v.departmentId).map((c) => ({ value: c.id, label: c.displayName }));
                return (
                  <tr key={v.id} className={v.id === highlight ? "bg-saffron-50" : "hover:bg-spruce-50/40"}>
                    <Td className="font-semibold tabular-nums">{v.queueNumber}</Td>
                    <Td>
                      <Link href={`/staff/patients/${v.patient.id}`} className="font-medium hover:underline">{v.patient.lastName.toUpperCase()}, {v.patient.firstName}</Link>
                      <div className="text-xs text-ink-soft"><IdText>{v.patient.mrn}</IdText> · {ageFrom(v.patient.dateOfBirth)} {sexShort(v.patient.sex)} · {v.type === "WALK_IN" ? "Walk-in" : `Appt ${formatTime(v.appointment?.scheduledStart, loc)}`}</div>
                    </Td>
                    <Td>{v.department.name}</Td>
                    <Td className="tabular-nums">{formatTime(v.arrivedAt, loc)}</Td>
                    <Td className="tabular-nums">{v.status === "WAITING" ? `${minutesSince(v.arrivedAt)} min` : "—"}</Td>
                    <Td><StatusBadge status={v.priority} kind="prio" /></Td>
                    <Td>
                      {v.status === "WAITING" ? (
                        <AssignClinicianForm action={assignClinicianAction.bind(null, v.id)} clinicians={deptClin} current={v.clinician?.id} />
                      ) : (
                        v.clinician?.displayName ?? "—"
                      )}
                    </Td>
                    <Td><StatusBadge status={v.status} kind="visit" /></Td>
                    <Td className="text-xs">
                      {v.status === "WAITING" && !v.clinician && <span className="font-medium text-saffron-800">Assign a clinician</span>}
                      {v.status === "WAITING" && v.clinician && <span>Waiting for {v.clinician.displayName}</span>}
                      {v.status === "IN_CONSULTATION" && <span>With clinician</span>}
                      {v.status === "COMPLETED" && (actor.perms.has("billing.view") ? <Link href={`/staff/billing/account?visit=${v.id}`} className="text-spruce-700 underline">Billing</Link> : <span>To billing</span>)}
                      {v.status === "WAITING" && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-muted">Left without being seen</summary>
                          <div className="mt-1 w-56"><ReasonForm action={cancelVisitAction.bind(null, v.id)} submit="Cancel visit" label="Note" /></div>
                        </details>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
