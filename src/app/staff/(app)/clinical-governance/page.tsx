import { requireStaff } from "@/server/actor";
import { clinicalGovernanceData } from "@/server/services/clinical-governance";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, humanize } from "@/lib/format";
import { Card, EmptyState, PageHeader, Pill, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/forms";
import { createClinicalReviewAction, updateClinicalReviewAction } from "../../actions/operations";

export const metadata = { title: "Clinical governance" };

const CATEGORIES = [
  { value: "M_AND_M", label: "Morbidity & Mortality (M&M)" },
  { value: "CREDENTIALING", label: "Credentialing & privileges" },
  { value: "PROTOCOL", label: "Clinical protocol" },
  { value: "INCIDENT", label: "Patient safety incident" },
];

const STATUS_OPTS = [
  { value: "OPEN", label: "Open" },
  { value: "IN_REVIEW", label: "In review" },
  { value: "CLOSED", label: "Closed" },
];

export default async function ClinicalGovernancePage() {
  const actor = await requireStaff(["clinical.governance", "department.manage"]);
  const [data, loc] = await Promise.all([load(() => clinicalGovernanceData(actor)), getLocale()]);

  return (
    <>
      <PageHeader
        eyebrow={data.isHospitalWide ? "Medical Director" : "Department Head"}
        title="Clinical governance & department oversight"
        subtitle="Monitor clinical quality metrics, clinician workload & credentials, and M&M / safety reviews."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active inpatients</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.kpis.activeAdmissions}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active OPD queue</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.kpis.waitingVisits}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active OT / surgical cases</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.kpis.surgeriesScheduled}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Unsigned draft notes</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-saffron-800">{data.kpis.unsignedDrafts}</p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Clinician roster & credentialing overview" bodyClassName="p-0">
            {data.clinicians.length === 0 ? (
              <EmptyState title="No clinicians in scope" />
            ) : (
              <Table caption="Clinicians">
                <thead>
                  <tr>
                    <Th>Clinician</Th>
                    <Th>Department</Th>
                    <Th>Roles</Th>
                    <Th align="right">OP visits</Th>
                    <Th align="right">Admissions</Th>
                    <Th align="right">OT cases</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.clinicians.map((c) => (
                    <tr key={c.id}>
                      <Td className="font-medium">
                        {c.displayName}
                        {c.title && <div className="text-xs text-muted">{c.title}</div>}
                      </Td>
                      <Td>{c.department?.name ?? "—"}</Td>
                      <Td className="text-xs">{c.roles.map((r) => humanize(r)).join(", ")}</Td>
                      <Td align="right" className="tabular-nums">{c._count.visits}</Td>
                      <Td align="right" className="tabular-nums">{c._count.attendingAdmissions}</Td>
                      <Td align="right" className="tabular-nums">{c._count.surgeonCases + c._count.anesthesiaCases}</Td>
                      <Td><StatusBadge status={c.user.status} kind="acct" /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Clinical reviews, M&M & quality log" bodyClassName="p-0">
            {data.reviews.length === 0 ? (
              <EmptyState title="No clinical reviews logged" />
            ) : (
              <Table caption="Clinical reviews">
                <thead>
                  <tr>
                    <Th>Title</Th>
                    <Th>Category</Th>
                    <Th>Department</Th>
                    <Th>Status</Th>
                    <Th>Logged</Th>
                    <Th><span className="sr-only">Update</span></Th>
                  </tr>
                </thead>
                <tbody>
                  {data.reviews.map((r) => (
                    <tr key={r.id} className="align-top">
                      <Td className="font-medium">
                        {r.title}
                        <div className="mt-0.5 text-xs font-normal text-ink-soft">{r.summary}</div>
                        {r.actionPlan && <div className="mt-0.5 text-xs font-normal text-spruce-700">Action: {r.actionPlan}</div>}
                      </Td>
                      <Td><Pill>{humanize(r.category)}</Pill></Td>
                      <Td>{r.department?.name ?? "Hospital-wide"}</Td>
                      <Td><StatusBadge status={r.status} kind="demo" label={humanize(r.status)} /></Td>
                      <Td className="whitespace-nowrap text-xs">{formatDateTime(r.createdAt, loc)}</Td>
                      <Td>
                        <details>
                          <summary className="cursor-pointer text-sm text-spruce-700">Review</summary>
                          <ActionForm action={updateClinicalReviewAction.bind(null, r.id)} className="mt-2 w-60 space-y-2">
                            <SelectField name="status" label="Status" defaultValue={r.status} options={STATUS_OPTS} />
                            <TextAreaField name="actionPlan" label="Action plan" rows={2} defaultValue={r.actionPlan ?? ""} />
                            <SubmitButton size="sm">Update</SubmitButton>
                          </ActionForm>
                        </details>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Log clinical / M&M review">
            <ActionForm action={createClinicalReviewAction} resetOnSuccess className="space-y-3">
              <TextField name="title" label="Title" required />
              <SelectField name="category" label="Category" options={CATEGORIES} required />
              <SelectField
                name="departmentId"
                label="Department"
                options={data.departments.map((d) => ({ value: d.id, label: d.name }))}
                placeholder="Hospital-wide"
              />
              <SelectField
                name="leadStaffId"
                label="Review lead"
                options={data.clinicians.map((c) => ({ value: c.id, label: c.displayName }))}
                placeholder="Self"
              />
              <TextAreaField name="summary" label="Clinical summary" rows={3} required />
              <TextAreaField name="actionPlan" label="Corrective / action plan" rows={2} />
              <SubmitButton>Log review</SubmitButton>
            </ActionForm>
          </Card>

          <Card title="Departments" bodyClassName="p-0">
            <Table caption="Department metrics">
              <thead><tr><Th>Department</Th><Th align="right">Staff</Th><Th align="right">OP</Th><Th align="right">IP</Th></tr></thead>
              <tbody>
                {data.departments.map((d) => (
                  <tr key={d.id}>
                    <Td className="font-medium">{d.name}</Td>
                    <Td align="right" className="tabular-nums">{d._count.staff}</Td>
                    <Td align="right" className="tabular-nums">{d._count.visits}</Td>
                    <Td align="right" className="tabular-nums">{d._count.admissions}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      </div>
    </>
  );
}
