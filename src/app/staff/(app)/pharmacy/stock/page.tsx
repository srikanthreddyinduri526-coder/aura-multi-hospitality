import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { stockOverview } from "@/server/services/pharmacy";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatCalendarDate, formatMoney } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pill, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";
import { AdjustStockForm, ReceiveStockForm } from "@/components/staff-forms";
import { adjustStockAction, receiveStockAction } from "../../../actions/departments";

export const metadata = { title: "Stock" };

export default async function Stock({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("pharmacy.stock");
  const sp = await searchParams;
  const f = { q: one(sp.q) ?? "", filter: one(sp.filter) ?? "" };
  const [{ rows, today }, loc] = await Promise.all([load(() => stockOverview(actor, f)), getLocale()]);
  const all = f.filter || f.q ? null : rows;
  const batchOpts = (all ?? rows).flatMap((m) =>
    m.batches.map((b) => ({ value: b.id, label: `${m.name} ${m.strength} · ${b.batchNo} · exp ${formatCalendarDate(b.expiryDate)} · ${b.quantityOnHand} on hand` })),
  );
  return (
    <>
      <PageHeader title="Pharmacy stock" subtitle="Usable stock excludes expired batches. Every change is recorded as a stock movement." />
      <Tabs
        current={f.filter || "all"}
        hrefFor={(k) => qs("/staff/pharmacy/stock", { q: f.q, filter: k === "all" ? undefined : k })}
        tabs={[{ key: "all", label: "All medicines" }, { key: "low", label: "Low stock" }, { key: "expiring", label: "Expired / expiring ≤ 60 days" }]}
      />
      <FilterBar action="/staff/pharmacy/stock" resetHref="/staff/pharmacy/stock">
        {f.filter && <input type="hidden" name="filter" value={f.filter} />}
        <FilterField label="Search"><input name="q" defaultValue={f.q} placeholder="Name or code" className={inputClass + " w-56"} /></FilterField>
      </FilterBar>
      <Card bodyClassName="p-0" className="mb-4">
        {rows.length === 0 ? <EmptyState title="No medicines match" /> : (
          <Table caption="Stock">
            <thead><tr><Th>Medicine</Th><Th>Code</Th><Th align="right">Usable on hand</Th><Th align="right">Reorder at</Th><Th>Next expiry</Th><Th align="right">Unit price</Th><Th>Batches</Th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="align-top">
                  <Td className="font-medium">{m.name} {m.strength}<div className="text-xs text-muted">{m.form}{!m.active && " · inactive"}</div></Td>
                  <Td><IdText>{m.code}</IdText></Td>
                  <Td align="right" className="tabular-nums">
                    {m.onHand} {m.unit}
                    <div className="mt-0.5 flex justify-end gap-1">
                      {m.low && <Pill tone="attention">Low stock</Pill>}
                      {m.expired > 0 && <Pill tone="critical">{m.expired} expired</Pill>}
                    </div>
                  </Td>
                  <Td align="right" className="tabular-nums">{m.reorderLevel}</Td>
                  <Td>{m.nextExpiry ? formatCalendarDate(m.nextExpiry) : "—"}{m.expiringSoon && <div><Pill tone="attention">Expiring soon</Pill></div>}</Td>
                  <Td align="right" className="tabular-nums">{formatMoney(m.unitPriceMinor, loc)}</Td>
                  <Td>
                    <details>
                      <summary className="cursor-pointer text-xs text-spruce-700">{m.batches.length} batch(es)</summary>
                      <ul className="mt-1 space-y-0.5 text-xs">
                        {m.batches.map((b) => (
                          <li key={b.id} className={b.expiryDate <= today ? "text-brick-700" : ""}>
                            <span className="id-mono">{b.batchNo}</span> · exp {formatCalendarDate(b.expiryDate)} · {b.quantityOnHand}{b.expiryDate <= today && " · EXPIRED — not dispensable"}
                          </li>
                        ))}
                      </ul>
                      <Link href={`/staff/pharmacy/movements?medicineId=${m.id}`} className="mt-1 inline-block text-xs text-spruce-700 hover:underline">Movements</Link>
                    </details>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Receive stock"><ReceiveStockForm action={receiveStockAction} medicines={(all ?? rows).filter((m) => m.active).map((m) => ({ value: m.id, label: `${m.name} ${m.strength}` }))} /></Card>
        <Card title="Adjust a batch" description="For breakage, count corrections or disposal of expired stock. A reason is required.">
          <AdjustStockForm action={adjustStockAction} batches={batchOpts} />
        </Card>
      </div>
    </>
  );
}
