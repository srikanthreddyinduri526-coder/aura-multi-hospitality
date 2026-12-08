import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { getAppointment, listClinicians } from "@/server/services/outpatient";
import { getPatientBanner } from "@/server/services/patients";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, utcToZonedLocal } from "@/lib/format";
import { Card, DL, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { PatientBanner } from "@/components/patient-banner";
import { ReasonForm, ScheduleForm } from "@/components/staff-forms";
import { ActionButton } from "@/components/forms";
import { cancelAppointmentAction, checkInAction, confirmAppointmentAction, declineAppointmentAction, proposeAppointmentAction } from "../../../actions/front";

export const metadata = { title: "Appointment" };

export default async function AppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("appointment.manage");
  const { id } = await params;
  const a = await load(() => getAppointment(actor, id));
  const [banner, loc, clinicians] = await Promise.all([load(() => getPatientBanner(actor, a.patientId)), getLocale(), listClinicians(a.departmentId)]);
  const clinOpts = clinicians.map((c) => ({ value: c.id, label: c.displayName }));
  const open = a.status === "REQUESTED" || a.status === "PROPOSED";
  const defaultStart = utcToZonedLocal(a.preferredStart, loc.timezone);
  return (
    <>
      <PageHeader back={{ href: "/staff/appointments?status=OPEN", label: "Appointments" }} title={`Appointment — ${a.department.name}`} actions={<StatusBadge status={a.status} kind="appt" />} />
      <PatientBanner p={banner} loc={loc} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Request" className="lg:col-span-1">
          <DL
            cols={1}
            items={[
              ["Reason", a.reason],
              ["Preferred time", formatDateTime(a.preferredStart, loc)],
              ["Scheduled", a.scheduledStart ? `${formatDateTime(a.scheduledStart, loc)} – ${formatDateTime(a.scheduledEnd, loc).slice(-5)}` : "—"],
              ["Clinician", a.clinician?.displayName ?? "—"],
              ["Proposed", a.proposedStart ? `${formatDateTime(a.proposedStart, loc)} with ${a.proposedClinician?.displayName ?? "—"}` : "—"],
              ["Message shown to patient", a.patientMessage ?? "—"],
              ["Source", a.source === "PORTAL" ? "Patient portal" : "Reception"],
              ["Received", formatDateTime(a.createdAt, loc)],
            ]}
          />
          {a.visit && (
            <p className="mt-3 text-sm">
              Visit <Link className="font-medium text-spruce-700 underline" href={`/staff/queue?highlight=${a.visit.id}`}>{a.visit.number}</Link> — {a.visit.status.toLowerCase().replace("_", " ")}
            </p>
          )}
        </Card>
        <div className="space-y-4 lg:col-span-2">
          {open && (
            <>
              <Card title="Confirm booking" description="Confirms immediately. The database rejects overlapping confirmed bookings for the same clinician.">
                <ScheduleForm action={confirmAppointmentAction.bind(null, a.id)} clinicians={clinOpts} defaultStart={defaultStart} submit="Confirm appointment" />
              </Card>
              <Card title="Propose a different time" description="The patient accepts the proposal from their portal.">
                <ScheduleForm action={proposeAppointmentAction.bind(null, a.id)} clinicians={clinOpts} defaultStart={defaultStart} submit="Send proposal" variant="secondary" message />
              </Card>
              <Card title="Decline request">
                <ReasonForm action={declineAppointmentAction.bind(null, a.id)} label="Reason (visible to the patient)" submit="Decline request" />
              </Card>
            </>
          )}
          {a.status === "CONFIRMED" && (
            <Card title="Arrival">
              <p className="mb-3 text-sm text-ink-soft">Check the patient in when they arrive. This creates the outpatient visit, places them in the queue and records the consultation charge.</p>
              <ActionButton action={checkInAction.bind(null, a.id)} variant="primary" size="md" pendingLabel="Checking in…">Check in now</ActionButton>
            </Card>
          )}
          {(open || a.status === "CONFIRMED") && (
            <Card title="Cancel appointment">
              <ReasonForm action={cancelAppointmentAction.bind(null, a.id)} label="Reason (visible to the patient)" submit="Cancel appointment" confirmMessage="Cancel this appointment?" />
            </Card>
          )}
          {!open && a.status !== "CONFIRMED" && <Notice tone="info">No further front-desk actions for a {a.status.toLowerCase().replace("_", " ")} appointment.</Notice>}
        </div>
      </div>
    </>
  );
}
