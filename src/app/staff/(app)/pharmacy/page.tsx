import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { prescriptionQueue } from "@/server/services/pharmacy";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { ageFrom, formatDateTime, sexShort } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pagination, StatusBadge, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";

export const metadata = { title: "Prescriptions" };

export default async function PharmacyQueue({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("pharmacy.dispense");
  const sp = await searchParams;
  const f = { status: one(sp.status) ?? "OPEN", q: one(sp.q) ?? "" };
  const [data, loc] = await Promise.all([load(() => prescriptionQueue(actor, { ...f, page: pageNum(sp.page) })), getLocale()]);
  const href = (o: Record<string, string | number | undefined>) => qs("/staff/pharmacy", { ...f, ...o });
  return (
    <>
      <PageHeader title="Prescriptions" subtitle="Oldest first. Dispense in full or in part; stock and charges update together." />
      <Tabs
        current={f.status}
        hrefFor={(k) => href({ status: k, page: undefined })}
        tabs={[
          { key: "OPEN", label: "To dispense" },
          { key: "PARTIALLY_DISPENSED", label: "Partly dispensed" },
          { key: "DISPENSED", label: "Dispensed" },
          { key: "CANCELLED", label: "Cancelled" },
          { key: "ALL", label: "All" },
        ]}
      />
      <FilterBar action="/staff/pharmacy" resetHref={`/staff/pharmacy?status=${f.status}`}>
        <input type="hidden" name="status" value={f.status} />
        <FilterField label="Search">
          <input name="q" defaultValue={f.q} placeholder="Rx no., MRN or name" className={inputClass + " w-64"} />
        </FilterField>
      </FilterBar>
      <Card bodyClassName="p-0">
        {data.rows.length === 0 ? <EmptyState title="No prescriptions">Nothing matches these filters.</EmptyState> : (
          <Table caption="Prescriptions">
            <thead><tr><Th>Rx</Th><Th>Patient</Th><Th>Medicines</Th><Th>Location</Th><Th>Prescriber</Th><Th>Written</Th><Th>Status</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
            <tbody>
              {data.rows.map((rx) => {
                const bed = rx.admission?.bedAssignments[0]?.bed;
                return (
                  <tr key={rx.id} className="hover:bg-spruce-50/40">
                    <Td><Link href={`/staff/pharmacy/${rx.id}`} className="hover:underline"><IdText>{rx.number}</IdText></Link></Td>
                    <Td>
                      <span className="font-medium">{rx.patient.lastName.toUpperCase()}, {rx.patient.firstName}</span>
                      <div className="text-xs text-ink-soft"><IdText>{rx.patient.mrn}</IdText> · {ageFrom(rx.patient.dateOfBirth)} {sexShort(rx.patient.sex)}</div>
                    </Td>
                    <Td className="max-w-72">
                      {rx.items.map((i, k) => (
                        <div key={k} className="text-xs">{i.medicine.name} {i.medicine.strength} <span className="text-muted">({i.quantityDispensed}/{i.quantityPrescribed})</span></div>
                      ))}
                    </Td>
                    <Td>{bed ? `${bed.room.ward.name} / ${bed.label}` : rx.visit ? `OPD ${rx.visit.number}` : "—"}</Td>
                    <Td>{data.prescribers[rx.prescriberId] ?? "—"}</Td>
                    <Td className="whitespace-nowrap">{formatDateTime(rx.createdAt, loc)}</Td>
                    <Td><StatusBadge status={rx.status} kind="rx" /></Td>
                    <Td className="text-right"><Link href={`/staff/pharmacy/${rx.id}`} className="text-sm font-medium text-spruce-700 hover:underline">{rx.status === "ACTIVE" || rx.status === "PARTIALLY_DISPENSED" ? "Dispense" : "View"}</Link></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={(p) => href({ page: p })} />
    </>
  );
}
