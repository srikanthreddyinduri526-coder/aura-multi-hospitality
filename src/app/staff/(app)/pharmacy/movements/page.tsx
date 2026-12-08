import { requireStaff } from "@/server/actor";
import { prisma } from "@/server/db";
import { stockMovements } from "@/server/services/pharmacy";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { formatDateTime, humanize } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pagination, Table, Td, Th, qs, selectClass } from "@/components/ui";

export const metadata = { title: "Stock movements" };

export default async function Movements({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("pharmacy.stock");
  const sp = await searchParams;
  const f = { medicineId: one(sp.medicineId) ?? "", type: one(sp.type) ?? "" };
  const [data, loc, meds] = await Promise.all([
    load(() => stockMovements(actor, { ...f, page: pageNum(sp.page) })),
    getLocale(),
    prisma.medicine.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, strength: true } }),
  ]);
  return (
    <>
      <PageHeader title="Stock movements" subtitle="Append-only ledger of receipts, dispenses and adjustments." />
      <FilterBar action="/staff/pharmacy/movements" resetHref="/staff/pharmacy/movements">
        <FilterField label="Medicine">
          <select name="medicineId" defaultValue={f.medicineId} className={selectClass}>
            <option value="">All</option>
            {meds.map((m) => <option key={m.id} value={m.id}>{m.name} {m.strength}</option>)}
          </select>
        </FilterField>
        <FilterField label="Type">
          <select name="type" defaultValue={f.type} className={selectClass}>
            <option value="">All</option>
            <option value="RECEIPT">Receipt</option>
            <option value="DISPENSE">Dispense</option>
            <option value="ADJUSTMENT">Adjustment</option>
          </select>
        </FilterField>
      </FilterBar>
      <Card bodyClassName="p-0">
        {data.rows.length === 0 ? <EmptyState title="No movements" /> : (
          <Table caption="Stock movements">
            <thead><tr><Th>When</Th><Th>Medicine</Th><Th>Batch</Th><Th>Type</Th><Th align="right">Change</Th><Th align="right">Balance</Th><Th>Reference</Th><Th>By</Th></tr></thead>
            <tbody>
              {data.rows.map((m) => (
                <tr key={m.id}>
                  <Td className="whitespace-nowrap">{formatDateTime(m.createdAt, loc)}</Td>
                  <Td>{m.medicine.name} {m.medicine.strength}</Td>
                  <Td><IdText>{m.batch.batchNo}</IdText></Td>
                  <Td>{humanize(m.type)}</Td>
                  <Td align="right" className={"tabular-nums font-medium " + (m.quantity < 0 ? "text-brick-700" : "text-spruce-700")}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</Td>
                  <Td align="right" className="tabular-nums">{m.balanceAfter}</Td>
                  <Td className="text-xs">{m.dispense ? <>{m.dispense.prescription.number} · {m.dispense.prescription.patient.mrn}</> : m.reason}</Td>
                  <Td>{data.names[m.actorId] ?? "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={(p) => qs("/staff/pharmacy/movements", { ...f, page: p })} />
    </>
  );
}
