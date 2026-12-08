import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { listInvoices } from "@/server/services/billing";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { formatDateTime, formatMoney } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pagination, StatusBadge, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";

export const metadata = { title: "Invoices" };

export default async function Invoices({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("billing.view");
  const sp = await searchParams;
  const f = { status: one(sp.status) ?? "", q: one(sp.q) ?? "" };
  const [data, loc] = await Promise.all([load(() => listInvoices(actor, { ...f, page: pageNum(sp.page) })), getLocale()]);
  const href = (o: Record<string, string | number | undefined>) => qs("/staff/billing/invoices", { ...f, ...o });
  return (
    <>
      <PageHeader title="Invoices" subtitle="Newest first." />
      <Tabs
        current={f.status || "all"}
        hrefFor={(k) => href({ status: k === "all" ? undefined : k, page: undefined })}
        tabs={[{ key: "all", label: "All" }, { key: "OUTSTANDING", label: "Outstanding" }, { key: "PAID", label: "Paid" }, { key: "VOID", label: "Void" }]}
      />
      <FilterBar action="/staff/billing/invoices" resetHref="/staff/billing/invoices">
        {f.status && <input type="hidden" name="status" value={f.status} />}
        <FilterField label="Search"><input name="q" defaultValue={f.q} placeholder="Invoice no., MRN or name" className={inputClass + " w-64"} /></FilterField>
      </FilterBar>
      <Card bodyClassName="p-0">
        {data.rows.length === 0 ? <EmptyState title="No invoices match" /> : (
          <Table caption="Invoices">
            <thead><tr><Th>Invoice</Th><Th>Patient</Th><Th>Encounter</Th><Th>Issued</Th><Th align="right">Total</Th><Th align="right">Balance</Th><Th>Status</Th></tr></thead>
            <tbody>
              {data.rows.map((i) => (
                <tr key={i.id} className="hover:bg-spruce-50/40">
                  <Td><Link href={`/staff/billing/invoices/${i.id}`} className="font-medium hover:underline"><IdText>{i.number}</IdText></Link></Td>
                  <Td>{i.patient.lastName.toUpperCase()}, {i.patient.firstName}<div className="text-xs text-ink-soft"><IdText>{i.patient.mrn}</IdText></div></Td>
                  <Td><IdText>{i.admission?.number ?? i.visit?.number ?? "—"}</IdText></Td>
                  <Td className="whitespace-nowrap">{formatDateTime(i.issuedAt, loc)}</Td>
                  <Td align="right" className="tabular-nums">{formatMoney(i.totalMinor, loc)}</Td>
                  <Td align="right" className="font-medium tabular-nums">{formatMoney(i.status === "VOID" ? 0 : i.totalMinor - i.paidMinor, loc)}</Td>
                  <Td><StatusBadge status={i.status} kind="inv" /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={(p) => href({ page: p })} />
    </>
  );
}
