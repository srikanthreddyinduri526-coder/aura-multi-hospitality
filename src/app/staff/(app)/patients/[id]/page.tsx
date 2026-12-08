import Link from "next/link";
import { BedDouble, CalendarPlus, ClipboardList, Stethoscope } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { prisma } from "@/server/db";
import { getPatientBanner, getPatientProfileForStaff } from "@/server/services/patients";
import { listClinicians, listDepartments } from "@/server/services/outpatient";
import { getLocale } from "@/server/settings";
import { fromNow, load, one, type SP } from "@/server/page";
import { formatDateTime, utcToZonedLocal } from "@/lib/format";
import { Card, DL, EmptyState, IdText, LinkButton, Notice, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { PatientBanner } from "@/components/patient-banner";
import { BookAppointmentForm, EmailInviteForm, PatientForm, WalkInForm } from "@/components/staff-forms";
import { bookAppointmentAction, invitePatientAction, updatePatientAction, walkInAction } from "../../../actions/front";

export const metadata = { title: "Patient" };

export default async function PatientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const actor = await requireStaff(["patient.search", "chart.view"]);
  const { id } = await params;
  const sp = await searchParams;
  const [p, banner, loc] = await Promise.all([
    load(() => getPatientProfileForStaff(actor, id)),
    load(() => getPatientBanner(actor, id)),
    getLocale(),
  ]);
  const can = (x: Parameters<typeof actor.perms.has>[0]) => actor.perms.has(x);
  const [appointments, visits, admissions] = await Promise.all([
    can("appointment.manage")
      ? prisma.appointment.findMany({ where: { patientId: id }, orderBy: { createdAt: "desc" }, take: 10, include: { department: true, clinician: true } })
      : [],
    prisma.visit.findMany({ where: { patientId: id }, orderBy: { arrivedAt: "desc" }, take: 10, include: { department: true, clinician: true } }),
    prisma.admission.findMany({ where: { patientId: id }, orderBy: { admittedAt: "desc" }, take: 10, include: { department: true, attending: true } }),
  ]);
  const needScheduling = can("appointment.manage") || can("visit.manage");
  const [departments, clinicians] = needScheduling ? await Promise.all([listDepartments({ clinicalOnly: true }), listClinicians()]) : [[], []];
  const deptOpts = departments.map((d) => ({ value: d.id, label: d.name }));
  const clinOpts = clinicians.map((c) => ({ value: c.id, label: c.displayName, departmentId: c.departmentId }));
  const dups = [...p.duplicateOf.map((f) => ({ id: f.id, other: f.candidate })), ...p.duplicateWith.map((f) => ({ id: f.id, other: f.patient }))];
  const tomorrow = fromNow(86400_000);
  tomorrow.setMinutes(0, 0, 0);
  const activeAdmission = admissions.find((a) => a.status === "ACTIVE");
  const openVisit = visits.find((v) => v.status === "WAITING" || v.status === "IN_CONSULTATION");
  return (
    <>
      <PageHeader
        back={{ href: "/staff/patients", label: "Patients" }}
        title="Patient record"
        actions={
          <>
            {can("chart.view") && <LinkButton href={`/staff/chart/${id}`} variant="primary" icon={Stethoscope}>Open chart</LinkButton>}
            {can("admission.admit") && !activeAdmission && <LinkButton href={`/staff/inpatients/new?patientId=${id}`} icon={BedDouble}>Admit</LinkButton>}
          </>
        }
      />
      <PatientBanner p={banner} loc={loc} chartLink={can("chart.view")} />
      {sp.registered && <div className="mb-4"><Notice tone="success" title={`Registered ${p.mrn}`}>{one(sp.dups) ? `${one(sp.dups)} possible duplicate record(s) were flagged — please review below.` : "No similar records were found."}</Notice></div>}
      {dups.length > 0 && (
        <div className="mb-4">
          <Notice tone="attention" title="Possible duplicate record">
            Similar to {dups.map((d, i) => (
              <span key={d.id}>{i > 0 && ", "}<Link className="underline" href={`/staff/patients/${d.other.id}`}>{d.other.firstName} {d.other.lastName} ({d.other.mrn})</Link></span>
            ))}. {can("patient.duplicates") && <Link className="font-medium underline" href="/staff/patients/duplicates">Review duplicates</Link>}
          </Notice>
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {can("patient.update") ? (
            <Card title="Demographics & contact">
              <PatientForm
                action={updatePatientAction.bind(null, id)}
                submit="Save changes"
                defaults={{
                  firstName: p.firstName,
                  lastName: p.lastName,
                  dateOfBirth: p.dateOfBirth.toISOString().slice(0, 10),
                  sex: p.sex,
                  phone: p.phone,
                  email: p.email ?? "",
                  addressLine: p.addressLine ?? "",
                  city: p.city ?? "",
                  emergencyContactName: p.emergencyContactName ?? "",
                  emergencyContactPhone: p.emergencyContactPhone ?? "",
                  bloodGroup: p.bloodGroup ?? "",
                  abhaNumber: p.abhaNumber ?? "",
                  abhaAddress: p.abhaAddress ?? "",
                }}
              />
            </Card>
          ) : (
            <Card title="Contact">
              <DL cols={3} items={[["Phone", p.phone], ["E-mail", p.email], ["City", p.city]]} />
            </Card>
          )}
          <Card title="Visits" bodyClassName="p-0">
            {visits.length === 0 ? <EmptyState title="No outpatient visits" /> : (
              <Table caption="Visits">
                <thead><tr><Th>Visit</Th><Th>Arrived</Th><Th>Department</Th><Th>Clinician</Th><Th>Status</Th><Th><span className="sr-only">Billing</span></Th></tr></thead>
                <tbody>
                  {visits.map((v) => (
                    <tr key={v.id}>
                      <Td><IdText>{v.number}</IdText></Td>
                      <Td>{formatDateTime(v.arrivedAt, loc)}</Td>
                      <Td>{v.department.name}</Td>
                      <Td>{v.clinician?.displayName ?? "—"}</Td>
                      <Td><StatusBadge status={v.status} kind="visit" /></Td>
                      <Td className="text-right">{can("billing.view") && <Link className="text-sm text-spruce-700 hover:underline" href={`/staff/billing/account?visit=${v.id}`}>Billing</Link>}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card title="Admissions" bodyClassName="p-0">
            {admissions.length === 0 ? <EmptyState title="No admissions" /> : (
              <Table caption="Admissions">
                <thead><tr><Th>Admission</Th><Th>Admitted</Th><Th>Discharged</Th><Th>Attending</Th><Th>Status</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
                <tbody>
                  {admissions.map((a) => (
                    <tr key={a.id}>
                      <Td><IdText>{a.number}</IdText></Td>
                      <Td>{formatDateTime(a.admittedAt, loc)}</Td>
                      <Td>{formatDateTime(a.dischargedAt, loc)}</Td>
                      <Td>{a.attending.displayName}</Td>
                      <Td><StatusBadge status={a.status} kind="adm" /></Td>
                      <Td className="text-right space-x-3">
                        {(can("bed.view") || can("chart.view")) && <Link className="text-sm text-spruce-700 hover:underline" href={`/staff/inpatients/${a.id}`}>Open</Link>}
                        {can("billing.view") && <Link className="text-sm text-spruce-700 hover:underline" href={`/staff/billing/account?admission=${a.id}`}>Billing</Link>}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          {can("visit.manage") && !openVisit && (
            <Card title={<span className="inline-flex items-center gap-1.5"><ClipboardList className="size-4" aria-hidden /> Walk-in / add to queue</span>}>
              <WalkInForm action={walkInAction} patientId={id} departments={deptOpts} clinicians={clinOpts} />
            </Card>
          )}
          {can("appointment.manage") && (
            <Card title={<span className="inline-flex items-center gap-1.5"><CalendarPlus className="size-4" aria-hidden /> Book appointment</span>}>
              <BookAppointmentForm action={bookAppointmentAction} patientId={id} departments={deptOpts} clinicians={clinOpts} defaultStart={utcToZonedLocal(tomorrow, loc.timezone)} />
            </Card>
          )}
          {appointments.length > 0 && (
            <Card title="Appointments" bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {appointments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                    <Link href={`/staff/appointments/${a.id}`} className="hover:underline">
                      {formatDateTime(a.scheduledStart ?? a.preferredStart, loc)} · {a.department.name}
                    </Link>
                    <StatusBadge status={a.status} kind="appt" />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {can("patient.invite") && (
            <Card title="Patient portal">
              {p.account ? (
                <p className="text-sm">Linked to <strong>{p.account.user.email}</strong> since {formatDateTime(p.account.linkedAt, loc)}.</p>
              ) : (
                <>
                  <p className="mb-3 text-sm text-ink-soft">Verify the patient&apos;s identity in person, then create a single-use invitation (valid 72 hours). The patient confirms their date of birth when activating.</p>
                  <EmailInviteForm action={invitePatientAction.bind(null, id)} defaultEmail={p.email ?? ""} />
                  {p.invitations.length > 0 && (
                    <p className="mt-2 text-xs text-muted">Last invitation {formatDateTime(p.invitations[0].createdAt, loc)} — {p.invitations[0].usedAt ? "used" : p.invitations[0].revokedAt ? "replaced" : p.invitations[0].expiresAt < new Date() ? "expired" : "pending"}.</p>
                  )}
                </>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
