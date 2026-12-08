import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { surgeryDashboard } from "@/server/services/surgery";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDateTime } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Pill, StatusBadge, Table, Tabs, Td, Th, qs } from "@/components/ui";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/forms";
import { scheduleSurgeryAction } from "../../actions/operations";

export const metadata = { title: "Surgery & Operating Theatre" };

export default async function SurgeryPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["surgery.view", "surgery.manage", "anesthesia.manage"]);
  const sp = await searchParams;
  const status = one(sp.status) ?? "ACTIVE";
  const [data, loc] = await Promise.all([load(() => surgeryDashboard(actor, { status })), getLocale()]);
  const canSchedule = actor.perms.has("surgery.manage");

  return (
    <>
      <PageHeader
        eyebrow="Operating Theatre & Anesthesia"
        title="Surgery schedule & OT board"
        subtitle="Manage surgical bookings, pre-anesthesia ASA evaluations, WHO safety checklist, and operative records."
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {data.theatres.map((t) => (
          <Card key={t.id} bodyClassName="flex items-center justify-between py-3">
            <div>
              <p className="text-sm font-semibold">{t.name}</p>
              <p className="text-xs text-muted"><IdText>{t.code}</IdText> · {t.specialty}</p>
            </div>
            <Pill tone={t.status === "IN_USE" ? "critical" : t.status === "MAINTENANCE" ? "attention" : "success"}>
              {t.status.replaceAll("_", " ")}
            </Pill>
          </Card>
        ))}
      </div>

      <Tabs
        current={status}
        hrefFor={(k) => qs("/staff/surgery", { status: k })}
        tabs={[
          { key: "ACTIVE", label: "Active schedule" },
          { key: "SCHEDULED", label: "Scheduled" },
          { key: "PRE_OP", label: "Pre-op" },
          { key: "IN_SURGERY", label: "In surgery" },
          { key: "RECOVERY", label: "Recovery" },
          { key: "COMPLETED", label: "Completed" },
          { key: "ALL", label: "All" },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className={canSchedule ? "xl:col-span-2" : "xl:col-span-3"}>
          <Card title="Surgical cases" bodyClassName="p-0">
            {data.cases.length === 0 ? (
              <EmptyState title="No surgical cases in this view" />
            ) : (
              <Table caption="Surgical cases">
                <thead>
                  <tr>
                    <Th>Case</Th>
                    <Th>Patient</Th>
                    <Th>Procedure / OT</Th>
                    <Th>Surgeon & Anesthetist</Th>
                    <Th>Scheduled</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.cases.map((c) => (
                    <tr key={c.id} className="align-top">
                      <Td>
                        <Link href={`/staff/surgery/${c.id}`} className="font-medium text-spruce-700 hover:underline">
                          <IdText>{c.number}</IdText>
                        </Link>
                        <div className="mt-1"><StatusBadge status={c.priority} kind="prio" /></div>
                      </Td>
                      <Td>
                        <span className="font-medium">{c.patient.lastName.toUpperCase()}, {c.patient.firstName}</span>
                        <div className="text-xs text-muted"><IdText>{c.patient.mrn}</IdText></div>
                      </Td>
                      <Td>
                        <span className="font-medium">{c.procedureName}</span>
                        <div className="text-xs text-muted">{c.theatre.name} · {c.specialty}</div>
                      </Td>
                      <Td className="text-xs">
                        <div>Surgeon: {c.leadSurgeon.displayName}</div>
                        <div className="text-muted">Anesth: {c.anesthetist?.displayName ?? "Unassigned"}</div>
                        {c.asaGrade && <div className="text-spruce-700">{c.asaGrade} · {c.anesthesiaType}</div>}
                      </Td>
                      <Td className="whitespace-nowrap text-xs">{formatDateTime(c.scheduledStart, loc)}</Td>
                      <Td><StatusBadge status={c.status} kind="surg" /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        {canSchedule && (
          <Card title="Schedule surgery">
            <ActionForm action={scheduleSurgeryAction} resetOnSuccess className="space-y-3">
              <SelectField
                name="patientId"
                label="Patient"
                options={data.patients.map((p) => ({ value: p.id, label: `${p.mrn} — ${p.firstName} ${p.lastName}` }))}
                placeholder="Choose patient…"
                required
              />
              <SelectField
                name="theatreId"
                label="Operating theatre"
                options={data.theatres.map((t) => ({ value: t.id, label: `${t.name} (${t.specialty})` }))}
                placeholder="Choose theatre…"
                required
              />
              <TextField name="procedureName" label="Procedure" placeholder="e.g. CABG / Laparoscopic Cholecystectomy" required />
              <TextField name="specialty" label="Specialty" placeholder="e.g. Cardiothoracic Surgery" required />
              <SelectField
                name="leadSurgeonId"
                label="Lead surgeon"
                options={data.surgeons.map((s) => ({ value: s.id, label: s.displayName }))}
                placeholder="Choose…"
                required
              />
              <SelectField
                name="anesthetistId"
                label="Anesthetist"
                options={data.anesthetists.map((a) => ({ value: a.id, label: a.displayName }))}
                placeholder="Optional"
              />
              <div className="grid grid-cols-2 gap-2">
                <TextField name="scheduledStart" type="datetime-local" label="Start time" required />
                <TextField name="durationMinutes" type="number" label="Duration (min)" defaultValue="90" required />
              </div>
              <SelectField
                name="priority"
                label="Priority"
                defaultValue="ROUTINE"
                options={[
                  { value: "ROUTINE", label: "Routine" },
                  { value: "URGENT", label: "Urgent" },
                  { value: "EMERGENCY", label: "Emergency" },
                ]}
              />
              <SelectField
                name="serviceItemId"
                label="Billing procedure tariff"
                options={data.procedures.map((pr) => ({ value: pr.id, label: pr.name }))}
                placeholder="Optional"
              />
              <TextAreaField name="preOpNotes" label="Pre-op notes" rows={2} />
              <SubmitButton>Book operating theatre</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
