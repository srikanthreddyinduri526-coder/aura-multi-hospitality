import { requireStaff } from "@/server/actor";
import { governanceOverview } from "@/server/services/governance";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Pill, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionForm, CheckboxField, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/forms";
import { createDemoRequestAction, reviewDemoRequestAction, saveAbdmConfigAction } from "../../actions/operations";

export const metadata = { title: "ABDM & platform governance" };

const DEMO_STATUS_OPTS = [
  { value: "NEW", label: "New" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
];

export default async function GovernancePage() {
  const actor = await requireStaff("platform.governance");
  const [data, loc] = await Promise.all([load(() => governanceOverview(actor)), getLocale()]);
  const abdm = data.abdm;

  return (
    <>
      <PageHeader
        eyebrow="Super Admin"
        title="ABDM, demo requests & platform governance"
        subtitle="Manage Ayushman Bharat Digital Mission (HFR / HPR / ABHA) configuration and hospital onboarding requests."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active branches</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.metrics.branchCount}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Registered staff</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.metrics.staffCount}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Patient records</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.metrics.patientCount}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Audit events logged</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.metrics.auditCount}</p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="ABDM / HFR / HPR configuration"
          actions={abdm?.sandboxMode ? <Pill tone="attention">Sandbox mode</Pill> : <Pill tone="success">Production</Pill>}
        >
          <ActionForm action={saveAbdmConfigAction} className="grid gap-3 sm:grid-cols-2">
            <TextField name="hfrId" label="Health Facility Registry (HFR) ID" defaultValue={abdm?.hfrId ?? "IN2910000412"} required />
            <TextField name="consentExpiryHours" type="number" label="Consent expiry (hours)" defaultValue={String(abdm?.consentExpiryHours ?? 24)} required />
            <TextField name="hipId" label="HIP ID" defaultValue={abdm?.hipId ?? "AURA-HIP-01"} required />
            <TextField name="hiuId" label="HIU ID" defaultValue={abdm?.hiuId ?? "AURA-HIU-01"} required />
            <div className="space-y-2 sm:col-span-2">
              <CheckboxField name="hprEnabled" label="Enable Healthcare Professionals Registry (HPR) verification" defaultChecked={abdm?.hprEnabled ?? true} />
              <CheckboxField name="abhaVerificationEnabled" label="Enable ABHA ID intake & verification at registration" defaultChecked={abdm?.abhaVerificationEnabled ?? true} />
              <CheckboxField name="sandboxMode" label="Run against ABDM Sandbox gateway" defaultChecked={abdm?.sandboxMode ?? true} />
            </div>
            <div className="sm:col-span-2">
              <SubmitButton>Save ABDM configuration</SubmitButton>
            </div>
          </ActionForm>
        </Card>

        <Card title="Log hospital demo / onboarding request">
          <ActionForm action={createDemoRequestAction} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
            <TextField name="hospitalName" label="Hospital / clinic name" required />
            <TextField name="contactName" label="Contact person" required />
            <TextField name="email" type="email" label="E-mail" required />
            <TextField name="phone" type="tel" label="Phone" required />
            <TextField name="city" label="City" />
            <TextField name="bedCount" type="number" label="Bed capacity" defaultValue="100" required />
            <TextField name="modulesInterest" label="Requested modules" placeholder="e.g. OT, Radiology, PM-JAY, Finance" wrapperClassName="sm:col-span-2" />
            <div className="sm:col-span-2">
              <SubmitButton>Submit demo request</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      </div>

      <Card title="Demo & tenant onboarding requests" className="mt-5" bodyClassName="p-0">
        {data.demoRequests.length === 0 ? (
          <EmptyState title="No demo requests yet" />
        ) : (
          <Table caption="Demo requests">
            <thead>
              <tr>
                <Th>Hospital</Th>
                <Th>Contact</Th>
                <Th align="right">Beds</Th>
                <Th>Modules</Th>
                <Th>Submitted</Th>
                <Th>Status</Th>
                <Th>Review</Th>
              </tr>
            </thead>
            <tbody>
              {data.demoRequests.map((r) => (
                <tr key={r.id} className="align-top">
                  <Td className="font-medium">
                    {r.hospitalName}
                    {r.city && <div className="text-xs text-muted">{r.city}</div>}
                  </Td>
                  <Td>
                    {r.contactName}
                    <div className="text-xs text-muted">
                      <IdText>{r.email}</IdText> · {r.phone}
                    </div>
                  </Td>
                  <Td align="right" className="tabular-nums">{r.bedCount}</Td>
                  <Td className="max-w-xs text-xs text-ink-soft">{r.modulesInterest ?? "Full suite"}</Td>
                  <Td className="whitespace-nowrap text-xs">{formatDateTime(r.createdAt, loc)}</Td>
                  <Td>
                    <StatusBadge status={r.status} kind="demo" />
                    {r.notes && <div className="mt-1 max-w-48 text-xs text-muted">{r.notes}</div>}
                  </Td>
                  <Td>
                    <details>
                      <summary className="cursor-pointer text-sm font-medium text-spruce-700">Update</summary>
                      <ActionForm action={reviewDemoRequestAction.bind(null, r.id)} className="mt-2 w-64 space-y-2">
                        <SelectField name="status" label="Status" defaultValue={r.status} options={DEMO_STATUS_OPTS} />
                        <TextAreaField name="notes" label="Notes" rows={2} defaultValue={r.notes ?? ""} />
                        <SubmitButton size="sm">Save</SubmitButton>
                      </ActionForm>
                    </details>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
