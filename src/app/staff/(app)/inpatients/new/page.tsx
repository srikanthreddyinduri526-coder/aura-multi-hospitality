import { redirect } from "next/navigation";
import { requireStaff } from "@/server/actor";
import { getPatientBanner } from "@/server/services/patients";
import { availableBeds } from "@/server/services/inpatient";
import { listClinicians, listDepartments } from "@/server/services/outpatient";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { Card, Notice, PageHeader } from "@/components/ui";
import { PatientBanner } from "@/components/patient-banner";
import { AdmitForm } from "@/components/staff-forms";
import { admitAction } from "../../../actions/front";

export const metadata = { title: "Admit patient" };

export default async function Admit({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("admission.admit");
  const sp = await searchParams;
  const patientId = one(sp.patientId);
  if (!patientId) redirect("/staff/patients");
  const [banner, beds, depts, clinicians, loc] = await Promise.all([
    load(() => getPatientBanner(actor, patientId)),
    availableBeds(),
    listDepartments({ clinicalOnly: true }),
    listClinicians(),
    getLocale(),
  ]);
  const openVisit = banner.visits[0];
  return (
    <>
      <PageHeader back={{ href: `/staff/patients/${patientId}`, label: "Patient" }} title="Admit patient" subtitle="Direct admission does not need an appointment. Only free, in-service beds are offered; the database prevents two patients sharing a bed." />
      <PatientBanner p={banner} loc={loc} />
      {banner.admissions.length > 0 ? (
        <Notice tone="attention" title="Already admitted">This patient already has an active admission ({banner.admissions[0].number}).</Notice>
      ) : (
        <Card>
          <AdmitForm
            action={admitAction}
            patientId={patientId}
            visitId={openVisit?.id}
            departments={depts.map((d) => ({ value: d.id, label: d.name }))}
            clinicians={clinicians.map((c) => ({ value: c.id, label: c.displayName, departmentId: c.departmentId }))}
            beds={beds.map((b) => ({ value: b.id, label: `${b.room.ward.name} — ${b.label}` }))}
            defaultBed={one(sp.bedId)}
          />
        </Card>
      )}
    </>
  );
}
