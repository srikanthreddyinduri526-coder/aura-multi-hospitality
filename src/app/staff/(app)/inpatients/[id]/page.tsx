import { Receipt, Stethoscope } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { prisma } from "@/server/db";
import { availableBeds, getAdmissionDetail } from "@/server/services/inpatient";
import { getPatientBanner } from "@/server/services/patients";
import { listClinicians } from "@/server/services/outpatient";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, utcToZonedLocal, humanize } from "@/lib/format";
import { Card, DL, LinkButton, Notice, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { PatientBanner } from "@/components/patient-banner";
import { CareTeamForm, DischargeForm, TransferForm } from "@/components/staff-forms";
import { careTeamAction, dischargeAction, transferAction } from "../../../actions/front";

export const metadata = { title: "Admission" };

export default async function AdmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff(["bed.view", "chart.view", "billing.view"]);
  const { id } = await params;
  const { adm, names } = await load(() => getAdmissionDetail(actor, id));
  const can = (p: Parameters<typeof actor.perms.has>[0]) => actor.perms.has(p);
  const active = adm.status === "ACTIVE";
  const [banner, loc, beds, clinicians, summary] = await Promise.all([
    load(() => getPatientBanner(actor, adm.patientId)),
    getLocale(),
    active && can("admission.transfer") ? availableBeds() : Promise.resolve([]),
    active && (can("admission.admit") || can("admission.discharge")) ? listClinicians() : Promise.resolve([]),
    prisma.clinicalNote.findFirst({ where: { admissionId: id, type: "DISCHARGE_SUMMARY" }, orderBy: { createdAt: "desc" }, select: { status: true } }),
  ]);
  return (
    <>
      <PageHeader
        back={{ href: "/staff/inpatients", label: "Inpatients" }}
        eyebrow={adm.number}
        title={`Admission — ${adm.department.name}`}
        actions={
          <>
            <StatusBadge status={adm.status} kind="adm" />
            {can("chart.view") && <LinkButton href={`/staff/chart/${adm.patientId}?ctx=adm:${adm.id}`} icon={Stethoscope} variant="primary">Open chart</LinkButton>}
            {can("billing.view") && <LinkButton href={`/staff/billing/account?admission=${adm.id}`} icon={Receipt}>Billing</LinkButton>}
          </>
        }
      />
      <PatientBanner p={banner} loc={loc} chartLink={can("chart.view")} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Admission">
            <DL
              cols={3}
              items={[
                ["Reason", adm.reason],
                ["Type", humanize(adm.source)],
                ["Attending", adm.attending.displayName],
                ["Admitted", `${formatDateTime(adm.admittedAt, loc)} by ${names[adm.admittedById] ?? "—"}`],
                ["Discharged", adm.dischargedAt ? `${formatDateTime(adm.dischargedAt, loc)} by ${names[adm.dischargedById ?? ""] ?? "—"}` : "—"],
                ["Disposition", adm.dischargeDisposition ? humanize(adm.dischargeDisposition) : "—"],
              ]}
            />
          </Card>
          <Card title="Bed history" description="Every transfer is kept; the open row is the current bed." bodyClassName="p-0">
            <Table caption="Bed history">
              <thead><tr><Th>Ward / bed</Th><Th>From</Th><Th>To</Th><Th>Reason</Th><Th>By</Th></tr></thead>
              <tbody>
                {adm.bedAssignments.map((b) => (
                  <tr key={b.id}>
                    <Td><span className="font-medium">{b.bed.label}</span> <span className="text-xs text-ink-soft">{b.bed.room.ward.name}</span></Td>
                    <Td>{formatDateTime(b.startedAt, loc)}</Td>
                    <Td>{b.endedAt ? formatDateTime(b.endedAt, loc) : <StatusBadge status="OCCUPIED" kind="bed" label="Current" />}</Td>
                    <Td>{b.reason ?? "—"}</Td>
                    <Td className="text-xs">{names[b.assignedById] ?? "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          {active && can("admission.transfer") && (
            <Card title="Transfer to another bed" description="Ends the current bed and opens the new one in a single transaction.">
              <TransferForm action={transferAction.bind(null, adm.id)} beds={beds.map((b) => ({ value: b.id, label: `${b.room.ward.name} — ${b.label}` }))} />
            </Card>
          )}
          {active && can("admission.discharge") && (
            <Card title="Discharge">
              {summary?.status !== "FINAL" && (
                <div className="mb-3">
                  <Notice tone="attention">
                    A finalized discharge summary is required to discharge home or transfer out.
                    {can("note.write") ? " Write it from the chart (Notes → Discharge summary)." : " Ask the attending clinician to finalize it."}
                  </Notice>
                </div>
              )}
              <DischargeForm action={dischargeAction.bind(null, adm.id)} defaultAt={utcToZonedLocal(new Date(), loc.timezone)} />
            </Card>
          )}
        </div>
        <Card title="Care team">
          <ul className="space-y-1.5 text-sm">
            {adm.careTeam.map((c) => (
              <li key={c.staffId} className="flex justify-between gap-2">
                <span>{c.staff.displayName}</span>
                <span className="text-xs text-ink-soft">{c.role}</span>
              </li>
            ))}
          </ul>
          {active && clinicians.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <CareTeamForm action={careTeamAction.bind(null, adm.id)} staff={clinicians.map((c) => ({ value: c.id, label: c.displayName }))} />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
