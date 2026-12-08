import { requirePatient } from "@/server/actor";
import { myAppointments } from "@/server/services/portal";
import { listDepartments } from "@/server/services/outpatient";
import { getLocale } from "@/server/settings";
import { formatDateTime, utcToZonedLocal } from "@/lib/format";
import { fromNow } from "@/server/page";
import { Card, EmptyState, Notice, StatusBadge } from "@/components/ui";
import { ActionButton, ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/forms";
import { ReasonForm } from "@/components/staff-forms";
import { acceptProposalAction, cancelOwnAppointmentAction, requestAppointmentAction } from "../../actions";

export const metadata = { title: "My appointments" };

const OPEN = ["REQUESTED", "PROPOSED", "CONFIRMED", "CHECKED_IN"];

export default async function Appointments() {
  const actor = await requirePatient();
  const [rows, depts, loc] = await Promise.all([myAppointments(actor), listDepartments({ appointmentsOnly: true }), getLocale()]);
  const upcoming = rows.filter((r) => OPEN.includes(r.status));
  const past = rows.filter((r) => !OPEN.includes(r.status));
  const minLocal = utcToZonedLocal(fromNow(60 * 60_000), loc.timezone);
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Appointments</h1>
      <div className="space-y-4">
        <Card title="Upcoming and requested" bodyClassName="p-0">
          {upcoming.length === 0 ? <EmptyState title="No upcoming appointments" /> : (
            <ul className="divide-y divide-line">
              {upcoming.map((a) => (
                <li key={a.id} className="space-y-2 px-4 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{a.department.name}{a.clinician && ` · ${a.clinician.displayName}`}</p>
                      <p className="text-sm text-ink-soft">
                        {a.status === "CONFIRMED" || a.status === "CHECKED_IN" ? formatDateTime(a.scheduledStart, loc) : `You asked for ${formatDateTime(a.preferredStart, loc)}`}
                      </p>
                      <p className="text-xs text-muted">Reason: {a.reason}</p>
                    </div>
                    <StatusBadge status={a.status} kind="appt" label={a.status === "REQUESTED" ? "Waiting for confirmation" : undefined} />
                  </div>
                  {a.status === "PROPOSED" && (
                    <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sm">
                      <p className="font-medium">The hospital offered a different time: {formatDateTime(a.proposedStart, loc)}{a.proposedClinicianName && ` with ${a.proposedClinicianName}`}.</p>
                      {a.patientMessage && <p className="mt-1 text-ink-soft">“{a.patientMessage}”</p>}
                      <div className="mt-2"><ActionButton action={acceptProposalAction.bind(null, a.id)} variant="primary" size="md">Accept this time</ActionButton></div>
                    </div>
                  )}
                  {(a.status === "REQUESTED" || a.status === "PROPOSED" || a.status === "CONFIRMED") && (
                    <details>
                      <summary className="cursor-pointer text-sm text-brick-700">Cancel this appointment</summary>
                      <div className="mt-2 max-w-md"><ReasonForm action={cancelOwnAppointmentAction.bind(null, a.id)} label="Reason (optional but helpful)" submit="Cancel appointment" confirmMessage="Cancel this appointment?" /></div>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card id="request" title="Request an appointment" description="Reception confirms your time, or offers another one if it is not available.">
          <ActionForm action={requestAppointmentAction} className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <SelectField name="departmentId" label="Department" placeholder="Choose…" required options={depts.map((d) => ({ value: d.id, label: d.name }))} />
            <TextField name="preferredStart" type="datetime-local" label="Preferred date and time" min={minLocal} required hint={`Times are in hospital time (${loc.timezone}).`} />
            <TextAreaField name="reason" label="What do you need help with?" rows={3} required wrapperClassName="sm:col-span-2" />
            <div className="sm:col-span-2"><SubmitButton pendingLabel="Sending…">Send request</SubmitButton></div>
          </ActionForm>
          <div className="mt-3"><Notice>For emergencies, do not use this form — go to the emergency department.</Notice></div>
        </Card>

        <Card title="Past and cancelled" bodyClassName="p-0">
          {past.length === 0 ? <p className="p-4 text-sm text-ink-soft">Nothing yet.</p> : (
            <ul className="divide-y divide-line">
              {past.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{a.department.name}</p>
                    <p className="text-xs text-ink-soft">{formatDateTime(a.scheduledStart ?? a.preferredStart, loc)}{a.patientMessage && ` · ${a.patientMessage}`}</p>
                  </div>
                  <StatusBadge status={a.status} kind="appt" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
