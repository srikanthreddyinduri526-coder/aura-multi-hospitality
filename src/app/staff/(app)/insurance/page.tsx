import { requireStaff } from "@/server/actor";
import { insuranceDashboard } from "@/server/services/insurance";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDate, formatMoney, humanize } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pill, StatusBadge, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";
import { ActionForm, SelectField, SubmitButton, TextAreaField, TextField } from "@/components/forms";
import { PolicyVerifier } from "@/components/policy-verifier";
import { createClaimAction, createPayerAction, updateClaimAction, verifyPolicyAction } from "../../actions/finance";

export const metadata = { title: "Insurance, TPA & PM-JAY" };

const CLAIM_TYPES = [
  { value: "PMJAY", label: "PM-JAY (₹5L Scheme)" },
  { value: "CASHLESS", label: "TPA Cashless" },
  { value: "REIMBURSEMENT", label: "Reimbursement" },
];

const PAYER_KINDS = [
  { value: "GOVERNMENT_PMJAY", label: "Government PM-JAY" },
  { value: "PRIVATE_TPA", label: "Private TPA" },
  { value: "CORPORATE", label: "Corporate" },
  { value: "CGHS_ECHS", label: "CGHS / ECHS" },
];

const CLAIM_NEXT = [
  { value: "PRE_AUTH_APPROVED", label: "Approve pre-auth" },
  { value: "CLAIM_SUBMITTED", label: "Submit final claim" },
  { value: "UNDER_QUERY", label: "Mark under TPA query" },
  { value: "SETTLED", label: "Settle claim & post payment" },
  { value: "REJECTED", label: "Reject claim" },
];

export default async function InsurancePage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("insurance.manage");
  const sp = await searchParams;
  const status = one(sp.status) ?? "ALL";
  const q = one(sp.q) ?? "";
  const [data, loc] = await Promise.all([
    load(() => insuranceDashboard(actor, { status: status === "ALL" ? undefined : status, q })),
    getLocale(),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="TPA, Cashless & PM-JAY Desk"
        title="Insurance claims & pre-authorizations"
        subtitle="Manage TPA cashless pre-auths, Ayushman Bharat PM-JAY ₹5L family cap claims, and invoice settlements."
      />
      <FilterBar action="/staff/insurance" resetHref={`/staff/insurance?status=${status}`}>
        <input type="hidden" name="status" value={status} />
        <FilterField label="Search">
          <input name="q" defaultValue={q} placeholder="Claim #, policy # or patient" className={inputClass + " w-64"} />
        </FilterField>
      </FilterBar>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active payers & TPAs</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.payers.length}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Total claimed (filtered)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.summary.totalClaimedMinor, loc)}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Total settled</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-spruce-700">{formatMoney(data.summary.totalSettledMinor, loc)}</p>
        </Card>
      </div>

      <Card title="Verify real policy number & benefit eligibility" className="mb-5">
        <PolicyVerifier
          verifyAction={verifyPolicyAction}
          payers={data.payers.map((p) => ({ value: p.id, label: p.name }))}
          loc={loc}
        />
      </Card>

      <Tabs
        current={status}
        hrefFor={(k) => qs("/staff/insurance", { status: k, q: q || undefined })}
        tabs={[
          { key: "ALL", label: "All claims" },
          { key: "PRE_AUTH_REQUESTED", label: "Pre-auth requested" },
          { key: "PRE_AUTH_APPROVED", label: "Pre-auth approved" },
          { key: "CLAIM_SUBMITTED", label: "Submitted" },
          { key: "UNDER_QUERY", label: "Under query" },
          { key: "SETTLED", label: "Settled" },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Claims & pre-authorizations" bodyClassName="p-0">
            {data.claims.length === 0 ? (
              <EmptyState title="No claims found" />
            ) : (
              <Table caption="Insurance claims">
                <thead>
                  <tr>
                    <Th>Claim</Th>
                    <Th>Patient & Policy</Th>
                    <Th>Payer / Scheme</Th>
                    <Th align="right">Claimed / Settled</Th>
                    <Th>Status</Th>
                    <Th><span className="sr-only">Update</span></Th>
                  </tr>
                </thead>
                <tbody>
                  {data.claims.map((c) => (
                    <tr key={c.id} className="align-top">
                      <Td>
                        <IdText>{c.number}</IdText>
                        <div className="text-xs text-muted">{formatDate(c.createdAt, loc)}</div>
                      </Td>
                      <Td>
                        <span className="font-medium">{c.patient.lastName.toUpperCase()}, {c.patient.firstName}</span>
                        <div className="text-xs text-muted"><IdText>{c.patient.mrn}</IdText> · Policy: {c.policyNumber}</div>
                        {c.invoice && <div className="text-xs text-spruce-700">Invoice: <IdText>{c.invoice.number}</IdText></div>}
                      </Td>
                      <Td>
                        <span className="font-medium">{c.payer.name}</span>
                        <div className="mt-0.5"><Pill>{humanize(c.claimType)}</Pill></div>
                      </Td>
                      <Td align="right" className="tabular-nums text-xs">
                        <div className="font-medium">{formatMoney(c.claimedMinor, loc)}</div>
                        {c.settledMinor > 0 && <div className="text-spruce-700">Settled: {formatMoney(c.settledMinor, loc)}</div>}
                        {c.approvedMinor > 0 && c.settledMinor === 0 && <div className="text-muted">Appr: {formatMoney(c.approvedMinor, loc)}</div>}
                      </Td>
                      <Td>
                        <StatusBadge status={c.status} kind="claim" />
                        {c.queryNotes && <div className="mt-1 max-w-44 text-xs text-brick-700">{c.queryNotes}</div>}
                      </Td>
                      <Td>
                        {c.status !== "SETTLED" && c.status !== "REJECTED" && (
                          <details>
                            <summary className="cursor-pointer text-sm font-medium text-spruce-700">Process</summary>
                            <ActionForm action={updateClaimAction.bind(null, c.id)} className="mt-2 w-64 space-y-2">
                              <SelectField name="status" label="Decision" options={CLAIM_NEXT} required />
                              <TextField name="approvedAmount" label={`Approved (${loc.currency})`} />
                              <TextField name="settledAmount" label={`Settled (${loc.currency})`} />
                              <TextField name="coPayAmount" label={`Patient co-pay (${loc.currency})`} />
                              <TextAreaField name="notes" label="TPA query / remark" rows={2} />
                              <SubmitButton size="sm">Save</SubmitButton>
                            </ActionForm>
                          </details>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Empanelled payers & schemes" bodyClassName="p-0">
            <Table caption="Payers">
              <thead><tr><Th>Code</Th><Th>Payer</Th><Th>Kind</Th><Th align="right">Annual cap</Th></tr></thead>
              <tbody>
                {data.payers.map((p) => (
                  <tr key={p.id}>
                    <Td><IdText>{p.code}</IdText></Td>
                    <Td className="font-medium">{p.name}</Td>
                    <Td>{humanize(p.kind)}</Td>
                    <Td align="right" className="tabular-nums">{p.annualCapMinor ? formatMoney(p.annualCapMinor, loc) : "Unlimited"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="File pre-auth / cashless claim">
            <ActionForm action={createClaimAction} resetOnSuccess className="space-y-3" aria-label="File pre-auth claim">
              <SelectField
                name="patientId"
                label="Patient"
                options={data.patients.map((p) => ({ value: p.id, label: `${p.mrn} — ${p.firstName} ${p.lastName}` }))}
                placeholder="Choose patient…"
                required
              />
              <SelectField
                name="payerId"
                label="Payer / TPA"
                options={data.payers.map((p) => ({ value: p.id, label: p.name }))}
                placeholder="Choose payer…"
                required
              />
              <SelectField name="claimType" label="Claim type" options={CLAIM_TYPES} required />
              <TextField name="policyNumber" label="Policy / PM-JAY card #" data-claim-input="1" required />
              <TextField name="abhaOrFamilyId" label="ABHA / Family ID (optional)" />
              <TextField name="claimedAmount" label={`Claimed amount (${loc.currency})`} required />
              <SelectField
                name="invoiceId"
                label="Link open invoice (optional)"
                options={data.openInvoices.map((i) => ({ value: i.id, label: `${i.number} — ${i.patient.firstName} ${i.patient.lastName} (${formatMoney(i.totalMinor - i.paidMinor, loc)} due)` }))}
                placeholder="No invoice yet"
              />
              <TextField name="tpaReference" label="TPA reference #" />
              <SubmitButton>Submit pre-auth / claim</SubmitButton>
            </ActionForm>
          </Card>

          <Card title="Add payer / TPA">
            <ActionForm action={createPayerAction} resetOnSuccess className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <TextField name="code" label="Code" placeholder="TPA-HDFC" required />
                <SelectField name="kind" label="Type" options={PAYER_KINDS} required />
              </div>
              <TextField name="name" label="Payer name" required />
              <div className="grid grid-cols-2 gap-2">
                <TextField name="annualCap" label={`Annual cap (${loc.currency})`} placeholder="500000" />
                <TextField name="contactPhone" label="Desk phone" />
              </div>
              <SubmitButton variant="secondary">Add payer</SubmitButton>
            </ActionForm>
          </Card>
        </div>
      </div>
    </>
  );
}
