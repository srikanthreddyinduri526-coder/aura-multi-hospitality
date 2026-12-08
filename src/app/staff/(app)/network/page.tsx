import { requireStaff } from "@/server/actor";
import { networkOverview } from "@/server/services/network";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatMoney, humanize, minorDigits } from "@/lib/format";
import { Card, EmptyState, IdText, Notice, PageHeader, Pill, Table, Tabs, Td, Th, qs } from "@/components/ui";
import { ActionForm, CheckboxField, SelectField, SubmitButton, TextField } from "@/components/forms";
import { saveBranchAction, saveTariffPlanAction, setTariffRateAction } from "../../actions/operations";

export const metadata = { title: "Hospital network & tariffs" };

const PAYER_TYPES = ["CASH", "TPA", "PMJAY", "CGHS", "CORPORATE"].map((v) => ({ value: v, label: humanize(v) }));

export default async function NetworkPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["branch.view", "branch.manage", "tariff.manage"]);
  const sp = await searchParams;
  const tab = one(sp.tab) ?? "operations";
  const [data, loc] = await Promise.all([load(() => networkOverview(actor)), getLocale()]);
  const canManageBranches = actor.perms.has("branch.manage");
  const canManageTariffs = actor.perms.has("tariff.manage");
  const digits = minorDigits(loc.currency);
  const priceStr = (minor: number) => (minor / 10 ** digits).toFixed(digits);
  const occPct = data.ops.totalBeds ? Math.round((data.ops.occupiedBeds / data.ops.totalBeds) * 100) : 0;

  return (
    <>
      <PageHeader
        eyebrow={canManageBranches ? "Hospital Admin" : "Branch Supervision (Read-only)"}
        title="Hospital network, operations & tariffs"
        subtitle="Supervise branch capacity, outpatient/inpatient throughput, and payer tariff schedules."
      />

      {!canManageBranches && !canManageTariffs && (
        <div className="mb-4">
          <Notice title="Read-only supervision mode">Your role has read-only access to branch operations, hospital branches, and tariff schedules.</Notice>
        </div>
      )}

      <Tabs
        current={tab}
        hrefFor={(k) => qs("/staff/network", { tab: k })}
        tabs={[
          { key: "operations", label: "Branch operations" },
          { key: "branches", label: "Branches", count: data.branches.length },
          { key: "tariffs", label: "Pricing & tariffs", count: data.tariffPlans.length },
        ]}
      />

      {tab === "operations" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Card bodyClassName="py-3">
              <p className="text-xs text-muted">Active inpatients</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{data.ops.activeAdmissions}</p>
            </Card>
            <Card bodyClassName="py-3">
              <p className="text-xs text-muted">Bed occupancy</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{occPct}%</p>
              <p className="text-xs text-muted">{data.ops.occupiedBeds} / {data.ops.totalBeds} beds</p>
            </Card>
            <Card bodyClassName="py-3">
              <p className="text-xs text-muted">Open OPD queue</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{data.ops.openVisits}</p>
            </Card>
            <Card bodyClassName="py-3">
              <p className="text-xs text-muted">Collected today</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.ops.paymentsTodayMinor, loc)}</p>
            </Card>
            <Card bodyClassName="py-3">
              <p className="text-xs text-muted">Outstanding receivables</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.ops.outstandingMinor, loc)}</p>
            </Card>
          </div>
          <Card title="Network facilities" bodyClassName="p-0">
            <Table caption="Branches">
              <thead>
                <tr>
                  <Th>Code</Th>
                  <Th>Facility</Th>
                  <Th>City / State</Th>
                  <Th>HFR ID</Th>
                  <Th align="right">Capacity</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {data.branches.map((b) => (
                  <tr key={b.id}>
                    <Td><IdText>{b.code}</IdText></Td>
                    <Td className="font-medium">{b.name} {b.isPrimary && <Pill tone="info">Primary</Pill>}</Td>
                    <Td>{b.city}, {b.state}</Td>
                    <Td><IdText>{b.hfrId ?? "—"}</IdText></Td>
                    <Td align="right" className="tabular-nums">{b.bedCapacity} beds</Td>
                    <Td>{b.active ? <Pill tone="success">Active</Pill> : <Pill tone="neutral">Inactive</Pill>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      )}

      {tab === "branches" && (
        <div className="space-y-4">
          <Card bodyClassName="p-0">
            {data.branches.length === 0 ? (
              <EmptyState title="No branches configured" />
            ) : (
              <Table caption="Hospital branches">
                <thead>
                  <tr>
                    <Th>Code</Th>
                    <Th>Name</Th>
                    <Th>Location</Th>
                    <Th>Phone</Th>
                    <Th>HFR ID</Th>
                    <Th align="right">Beds</Th>
                    <Th>Status</Th>
                    {canManageBranches && <Th><span className="sr-only">Edit</span></Th>}
                  </tr>
                </thead>
                <tbody>
                  {data.branches.map((b) => (
                    <tr key={b.id} className="align-top">
                      <Td><IdText>{b.code}</IdText></Td>
                      <Td className="font-medium">{b.name} {b.isPrimary && <Pill tone="info">Hub</Pill>}</Td>
                      <Td>{b.city}, {b.state}</Td>
                      <Td>{b.phone ?? "—"}</Td>
                      <Td><IdText>{b.hfrId ?? "—"}</IdText></Td>
                      <Td align="right" className="tabular-nums">{b.bedCapacity}</Td>
                      <Td>{b.active ? <Pill tone="success">Active</Pill> : <Pill tone="neutral">Inactive</Pill>}</Td>
                      {canManageBranches && (
                        <Td>
                          <details>
                            <summary className="cursor-pointer text-sm text-spruce-700">Edit</summary>
                            <ActionForm action={saveBranchAction.bind(null, b.id)} className="mt-2 w-72 space-y-2">
                              <TextField name="code" label="Code" defaultValue={b.code} required />
                              <TextField name="name" label="Name" defaultValue={b.name} required />
                              <TextField name="city" label="City" defaultValue={b.city} required />
                              <TextField name="state" label="State" defaultValue={b.state} required />
                              <TextField name="phone" label="Phone" defaultValue={b.phone ?? ""} />
                              <TextField name="hfrId" label="HFR ID" defaultValue={b.hfrId ?? ""} />
                              <TextField name="bedCapacity" type="number" label="Bed capacity" defaultValue={String(b.bedCapacity)} required />
                              <CheckboxField name="isPrimary" label="Primary hub" defaultChecked={b.isPrimary} />
                              <CheckboxField name="active" label="Active" defaultChecked={b.active} />
                              <SubmitButton size="sm">Save</SubmitButton>
                            </ActionForm>
                          </details>
                        </Td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          {canManageBranches && (
            <Card title="Add hospital branch" className="max-w-3xl">
              <ActionForm action={saveBranchAction.bind(null, null)} resetOnSuccess className="grid gap-3 sm:grid-cols-3">
                <TextField name="code" label="Branch code" placeholder="AURA-BLR" required />
                <TextField name="name" label="Branch name" required wrapperClassName="sm:col-span-2" />
                <TextField name="city" label="City" required />
                <TextField name="state" label="State" required />
                <TextField name="bedCapacity" type="number" label="Bed capacity" defaultValue="100" required />
                <TextField name="phone" label="Phone" />
                <TextField name="hfrId" label="ABDM HFR ID" />
                <div className="flex items-end gap-4 pb-2">
                  <CheckboxField name="isPrimary" label="Primary hub" />
                  <CheckboxField name="active" label="Active" defaultChecked />
                </div>
                <div className="sm:col-span-3"><SubmitButton>Add branch</SubmitButton></div>
              </ActionForm>
            </Card>
          )}
        </div>
      )}

      {tab === "tariffs" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {data.tariffPlans.map((plan) => (
              <Card
                key={plan.id}
                title={<><IdText>{plan.code}</IdText> · {plan.name}</>}
                description={`${humanize(plan.payerType)} · Discount ${plan.discountPercent}% · Markup ${plan.markupPercent}%`}
                actions={plan.active ? <Pill tone="success">Active</Pill> : <Pill tone="neutral">Inactive</Pill>}
                bodyClassName="p-0"
              >
                {plan.rates.length === 0 ? (
                  <p className="p-4 text-sm text-ink-soft">Uses standard catalog prices ({plan.discountPercent ? `${plan.discountPercent}% discount` : "no overrides"}).</p>
                ) : (
                  <Table caption={`${plan.name} rates`}>
                    <thead><tr><Th>Service</Th><Th align="right">Standard</Th><Th align="right">Plan rate</Th></tr></thead>
                    <tbody>
                      {plan.rates.map((r) => (
                        <tr key={r.id}>
                          <Td>{r.serviceItem.name}</Td>
                          <Td align="right" className="tabular-nums text-muted">{formatMoney(r.serviceItem.priceMinor, loc)}</Td>
                          <Td align="right" className="font-medium tabular-nums">{formatMoney(r.rateMinor, loc)}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
            ))}
          </div>

          {canManageTariffs && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Create tariff plan">
                <ActionForm action={saveTariffPlanAction.bind(null, null)} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
                  <TextField name="code" label="Plan code" placeholder="TPA-STAR" required />
                  <TextField name="name" label="Plan name" required />
                  <SelectField name="payerType" label="Payer type" options={PAYER_TYPES} required />
                  <TextField name="discountPercent" type="number" label="Discount %" defaultValue="0" required />
                  <TextField name="markupPercent" type="number" label="Markup %" defaultValue="0" required />
                  <div className="flex items-end pb-2"><CheckboxField name="active" label="Active" defaultChecked /></div>
                  <TextField name="notes" label="Notes" wrapperClassName="sm:col-span-2" />
                  <div className="sm:col-span-2"><SubmitButton>Save tariff plan</SubmitButton></div>
                </ActionForm>
              </Card>

              <Card title="Set service price override">
                <ActionForm action={setTariffRateAction} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    name="planId"
                    label="Tariff plan"
                    options={data.tariffPlans.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` }))}
                    placeholder="Choose…"
                    required
                  />
                  <SelectField
                    name="serviceItemId"
                    label="Service"
                    options={data.services.map((s) => ({ value: s.id, label: `${s.name} (${priceStr(s.priceMinor)})` }))}
                    placeholder="Choose…"
                    required
                  />
                  <TextField name="rate" label={`Override rate (${loc.currency})`} required />
                  <div className="flex items-end"><SubmitButton>Set rate</SubmitButton></div>
                </ActionForm>
              </Card>
            </div>
          )}
        </div>
      )}
    </>
  );
}
