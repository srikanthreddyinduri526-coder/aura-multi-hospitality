import { requireStaff } from "@/server/actor";
import { adminCatalog } from "@/server/services/admin";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatMoney, humanize, minorDigits } from "@/lib/format";
import { Card, IdText, PageHeader, Pill, StatusBadge, Table, Tabs, Td, Th, qs } from "@/components/ui";
import { ActionButton, ActionForm, CheckboxField, SelectField, SubmitButton, TextField } from "@/components/forms";
import {
  addBedsAction,
  addRoomAction,
  departmentActiveAction,
  saveDepartmentAction,
  saveLabTestAction,
  saveMedicineAction,
  saveServiceAction,
  saveSettingsAction,
  saveWardAction,
} from "../../actions/admin";

export const metadata = { title: "Hospital setup" };

const DEPT_KINDS = ["CLINICAL", "LABORATORY", "PHARMACY", "NURSING", "ADMINISTRATIVE"].map((v) => ({ value: v, label: humanize(v) }));
const CATEGORIES = ["CONSULTATION", "LABORATORY", "RADIOLOGY", "PHARMACY", "ROOM", "PROCEDURE", "NURSING", "OTHER"].map((v) => ({ value: v, label: humanize(v) }));

export default async function Admin({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("admin.config");
  const sp = await searchParams;
  const tab = one(sp.tab) ?? "settings";
  const [c, loc] = await Promise.all([load(() => adminCatalog(actor)), getLocale()]);
  const digits = minorDigits(loc.currency);
  const price = (minor: number) => (minor / 10 ** digits).toFixed(digits);
  const svcOpts = (cat?: string) => c.services.filter((s) => s.active && (!cat || s.category === cat)).map((s) => ({ value: s.id, label: `${s.name} (${formatMoney(s.priceMinor, loc)})` }));
  const s = c.settings;
  return (
    <>
      <PageHeader title="Hospital setup" subtitle="Configuration changes are audited. Prices apply to new charges only." />
      <Tabs
        current={tab}
        hrefFor={(k) => qs("/staff/admin", { tab: k })}
        tabs={[
          { key: "settings", label: "Hospital" },
          { key: "departments", label: "Departments", count: c.departments.length },
          { key: "services", label: "Services & prices", count: c.services.length },
          { key: "wards", label: "Wards & beds", count: c.wards.length },
          { key: "lab", label: "Lab tests", count: c.labTests.length },
          { key: "medicines", label: "Medicines", count: c.medicines.length },
        ]}
      />

      {tab === "settings" && (
        <Card title="Hospital details, currency and time zone" className="max-w-3xl">
          <ActionForm action={saveSettingsAction} className="grid gap-3 sm:grid-cols-2">
            <TextField name="name" label="Hospital name" defaultValue={s?.name} required />
            <TextField name="shortName" label="Short name" defaultValue={s?.shortName} required />
            <TextField name="addressLine" label="Address" defaultValue={s?.addressLine ?? ""} wrapperClassName="sm:col-span-2" />
            <TextField name="phone" label="Phone" defaultValue={s?.phone ?? ""} />
            <TextField name="timezone" label="Time zone (IANA)" defaultValue={s?.timezone} required hint="e.g. Asia/Kolkata, Europe/London" />
            <TextField name="currency" label="Currency (ISO code)" defaultValue={s?.currency} required hint="Locked once any charge exists" />
            <TextField name="currencyLocale" label="Number format locale" defaultValue={s?.currencyLocale} required hint="e.g. en-IN" />
            <div className="sm:col-span-2"><SubmitButton>Save settings</SubmitButton></div>
          </ActionForm>
        </Card>
      )}

      {tab === "departments" && (
        <div className="space-y-4">
          <Card bodyClassName="p-0">
            <Table caption="Departments">
              <thead><tr><Th>Code</Th><Th>Name</Th><Th>Kind</Th><Th>Appointments</Th><Th>Consultation fee</Th><Th align="right">Staff</Th><Th>Status</Th><Th><span className="sr-only">Edit</span></Th></tr></thead>
              <tbody>
                {c.departments.map((d) => (
                  <tr key={d.id} className="align-top">
                    <Td><IdText>{d.code}</IdText></Td>
                    <Td className="font-medium">{d.name}</Td>
                    <Td>{humanize(d.kind)}</Td>
                    <Td>{d.acceptsAppointments ? "Yes" : "No"}</Td>
                    <Td>{d.consultationItem ? formatMoney(d.consultationItem.priceMinor, loc) : "—"}</Td>
                    <Td align="right" className="tabular-nums">{d._count.staff}</Td>
                    <Td>{d.active ? <Pill tone="success">Open</Pill> : <Pill tone="neutral">Closed</Pill>}</Td>
                    <Td className="whitespace-nowrap">
                      <details>
                        <summary className="cursor-pointer text-sm text-spruce-700">Edit</summary>
                        <div className="mt-2 w-80">
                          <ActionForm action={saveDepartmentAction.bind(null, d.id)} className="space-y-2">
                            <TextField name="code" label="Code" defaultValue={d.code} required />
                            <TextField name="name" label="Name" defaultValue={d.name} required />
                            <SelectField name="kind" label="Kind" defaultValue={d.kind} options={DEPT_KINDS} />
                            <SelectField name="consultationItemId" label="Consultation charge" defaultValue={d.consultationItemId ?? ""} placeholder="None" options={svcOpts("CONSULTATION")} />
                            <CheckboxField name="acceptsAppointments" label="Accepts appointments" defaultChecked={d.acceptsAppointments} />
                            <SubmitButton size="sm">Save</SubmitButton>
                          </ActionForm>
                          <div className="mt-2">
                            <ActionButton action={departmentActiveAction.bind(null, d.id, !d.active)} variant={d.active ? "danger" : "secondary"}>{d.active ? "Close department" : "Reopen department"}</ActionButton>
                          </div>
                        </div>
                      </details>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card title="Add department" className="max-w-3xl">
            <ActionForm action={saveDepartmentAction.bind(null, null)} className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
              <TextField name="code" label="Code" required />
              <TextField name="name" label="Name" required />
              <SelectField name="kind" label="Kind" defaultValue="CLINICAL" options={DEPT_KINDS} />
              <SelectField name="consultationItemId" label="Consultation charge" placeholder="None" options={svcOpts("CONSULTATION")} />
              <CheckboxField name="acceptsAppointments" label="Accepts appointments" />
              <div className="sm:col-span-2"><SubmitButton>Add department</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}

      {tab === "services" && (
        <div className="space-y-4">
          <Card bodyClassName="p-0">
            <Table caption="Service items">
              <thead><tr><Th>Code</Th><Th>Name</Th><Th>Category</Th><Th align="right">Price</Th><Th>Status</Th><Th><span className="sr-only">Edit</span></Th></tr></thead>
              <tbody>
                {c.services.map((sv) => (
                  <tr key={sv.id} className="align-top">
                    <Td><IdText>{sv.code}</IdText></Td>
                    <Td className="font-medium">{sv.name}</Td>
                    <Td>{humanize(sv.category)}</Td>
                    <Td align="right" className="tabular-nums">{formatMoney(sv.priceMinor, loc)}</Td>
                    <Td>{sv.active ? <Pill tone="success">Active</Pill> : <Pill tone="neutral">Inactive</Pill>}</Td>
                    <Td>
                      <details>
                        <summary className="cursor-pointer text-sm text-spruce-700">Edit</summary>
                        <div className="mt-2 w-72">
                          <ActionForm action={saveServiceAction.bind(null, sv.id)} className="space-y-2">
                            <TextField name="code" label="Code" defaultValue={sv.code} required />
                            <TextField name="name" label="Name" defaultValue={sv.name} required />
                            <SelectField name="category" label="Category" defaultValue={sv.category} options={CATEGORIES} />
                            <TextField name="price" label={`Price (${loc.currency})`} defaultValue={price(sv.priceMinor)} inputMode="decimal" required />
                            <CheckboxField name="active" label="Active" defaultChecked={sv.active} />
                            <SubmitButton size="sm">Save</SubmitButton>
                          </ActionForm>
                        </div>
                      </details>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card title="Add service" className="max-w-3xl">
            <ActionForm action={saveServiceAction.bind(null, null)} className="grid gap-3 sm:grid-cols-4" resetOnSuccess>
              <TextField name="code" label="Code" required />
              <TextField name="name" label="Name" required wrapperClassName="sm:col-span-2" />
              <SelectField name="category" label="Category" defaultValue="PROCEDURE" options={CATEGORIES} />
              <TextField name="price" label={`Price (${loc.currency})`} inputMode="decimal" required />
              <div className="sm:col-span-4"><SubmitButton>Add service</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}

      {tab === "wards" && (
        <div className="space-y-4">
          {c.wards.map((w) => (
            <Card
              key={w.id}
              title={<>{w.name} <span className="id-mono text-xs text-muted">{w.code}</span></>}
              description={`${w.department?.name ?? "No department"} · daily rate ${w.dailyItem ? formatMoney(w.dailyItem.priceMinor, loc) : "not set"}`}
            >
              <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
                <div className="space-y-3">
                  {w.rooms.map((r) => (
                    <div key={r.id} className="rounded border border-line p-3">
                      <div className="mb-2 text-sm font-medium">Room {r.name}</div>
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {r.beds.map((b) => (
                          <StatusBadge key={b.id} status={b.outOfService ? "OUT_OF_SERVICE" : b.assignments.length ? "OCCUPIED" : "AVAILABLE"} kind="bed" label={b.label} />
                        ))}
                      </div>
                      <ActionForm action={addBedsAction.bind(null, r.id)} className="flex flex-wrap items-end gap-2" resetOnSuccess>
                        <TextField name="labels" label="Add beds (comma-separated labels)" placeholder="A1-5, A1-6" wrapperClassName="min-w-60" />
                        <SubmitButton size="sm" variant="secondary">Add beds</SubmitButton>
                      </ActionForm>
                    </div>
                  ))}
                  <ActionForm action={addRoomAction.bind(null, w.id)} className="flex flex-wrap items-end gap-2" resetOnSuccess>
                    <TextField name="name" label="New room name" />
                    <SubmitButton size="sm" variant="secondary">Add room</SubmitButton>
                  </ActionForm>
                </div>
                <details>
                  <summary className="cursor-pointer text-sm text-spruce-700">Edit ward</summary>
                  <ActionForm action={saveWardAction.bind(null, w.id)} className="mt-2 space-y-2">
                    <TextField name="code" label="Code" defaultValue={w.code} required />
                    <TextField name="name" label="Name" defaultValue={w.name} required />
                    <SelectField name="departmentId" label="Department" defaultValue={w.departmentId ?? ""} placeholder="None" options={c.departments.map((d) => ({ value: d.id, label: d.name }))} />
                    <SelectField name="dailyItemId" label="Daily room charge" defaultValue={w.dailyItemId ?? ""} placeholder="None" options={svcOpts("ROOM")} />
                    <SubmitButton size="sm">Save ward</SubmitButton>
                  </ActionForm>
                </details>
              </div>
            </Card>
          ))}
          <Card title="Add ward" className="max-w-3xl">
            <ActionForm action={saveWardAction.bind(null, null)} className="grid gap-3 sm:grid-cols-2" resetOnSuccess>
              <TextField name="code" label="Code" required />
              <TextField name="name" label="Name" required />
              <SelectField name="departmentId" label="Department" placeholder="None" options={c.departments.map((d) => ({ value: d.id, label: d.name }))} />
              <SelectField name="dailyItemId" label="Daily room charge" placeholder="None" options={svcOpts("ROOM")} />
              <div className="sm:col-span-2"><SubmitButton>Add ward</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}

      {tab === "lab" && (
        <div className="space-y-4">
          <Card bodyClassName="p-0">
            <Table caption="Lab tests">
              <thead><tr><Th>Code</Th><Th>Test</Th><Th>Specimen</Th><Th>Unit</Th><Th>Reference</Th><Th align="right">Price</Th></tr></thead>
              <tbody>
                {c.labTests.map((t) => (
                  <tr key={t.id}>
                    <Td><IdText>{t.code}</IdText></Td>
                    <Td className="font-medium">{t.name}</Td>
                    <Td>{t.specimen}</Td>
                    <Td>{t.unit ?? "—"}</Td>
                    <Td>{t.refText ?? (t.refLow != null || t.refHigh != null ? `${t.refLow ?? ""}–${t.refHigh ?? ""}` : "—")}</Td>
                    <Td align="right" className="tabular-nums">{formatMoney(t.serviceItem.priceMinor, loc)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card title="Add lab test" className="max-w-3xl">
            <ActionForm action={saveLabTestAction} className="grid gap-3 sm:grid-cols-3" resetOnSuccess>
              <TextField name="code" label="Code" required />
              <TextField name="name" label="Name" required />
              <TextField name="specimen" label="Specimen" required />
              <TextField name="unit" label="Unit" />
              <TextField name="refLow" label="Ref. low" inputMode="decimal" />
              <TextField name="refHigh" label="Ref. high" inputMode="decimal" />
              <TextField name="refText" label="Ref. text (non-numeric)" placeholder="Negative" />
              <SelectField name="serviceItemId" label="Billing item" placeholder="Choose…" required options={svcOpts("LABORATORY")} wrapperClassName="sm:col-span-2" />
              <div className="sm:col-span-3"><SubmitButton>Add lab test</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}

      {tab === "medicines" && (
        <div className="space-y-4">
          <Card bodyClassName="p-0">
            <Table caption="Medicines">
              <thead><tr><Th>Code</Th><Th>Medicine</Th><Th>Form</Th><Th>Unit</Th><Th align="right">Unit price</Th><Th align="right">Reorder level</Th></tr></thead>
              <tbody>
                {c.medicines.map((m) => (
                  <tr key={m.id}>
                    <Td><IdText>{m.code}</IdText></Td>
                    <Td className="font-medium">{m.name} {m.strength}</Td>
                    <Td>{m.form}</Td>
                    <Td>{m.unit}</Td>
                    <Td align="right" className="tabular-nums">{formatMoney(m.unitPriceMinor, loc)}</Td>
                    <Td align="right" className="tabular-nums">{m.reorderLevel}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          <Card title="Add medicine" className="max-w-3xl">
            <ActionForm action={saveMedicineAction} className="grid gap-3 sm:grid-cols-4" resetOnSuccess>
              <TextField name="code" label="Code" required />
              <TextField name="name" label="Name" required wrapperClassName="sm:col-span-2" />
              <TextField name="strength" label="Strength" required />
              <TextField name="form" label="Form" placeholder="Tablet" required />
              <TextField name="unit" label="Unit" placeholder="tab" required />
              <TextField name="unitPrice" label={`Unit price (${loc.currency})`} inputMode="decimal" required />
              <TextField name="reorderLevel" label="Reorder level" defaultValue="50" inputMode="numeric" required />
              <div className="sm:col-span-4"><SubmitButton>Add medicine</SubmitButton></div>
            </ActionForm>
          </Card>
        </div>
      )}
    </>
  );
}
