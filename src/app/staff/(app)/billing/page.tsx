import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { pendingChargeGroups } from "@/server/services/billing";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDate, formatMoney } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, StatusBadge, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";

export const metadata = { title: "Pending charges" };

export default async function Billing({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("billing.view");
  const sp = await searchParams;
  const f = { kind: one(sp.kind) ?? "", q: one(sp.q) ?? "" };
  const [groups, loc] = await Promise.all([load(() => pendingChargeGroups(actor, f)), getLocale()]);
  const total = groups.reduce((s, g) => s + g.totalMinor, 0);
  return (
    <>
      <PageHeader title="Pending charges" subtitle={`Charges posted by clinics, the lab, pharmacy and wards that are not yet invoiced · ${groups.length} account(s) · ${formatMoney(total, loc)}`} />
      <Tabs
        current={f.kind || "all"}
        hrefFor={(k) => qs("/staff/billing", { q: f.q, kind: k === "all" ? undefined : k })}
        tabs={[{ key: "all", label: "All" }, { key: "OP", label: "Outpatient" }, { key: "IP", label: "Inpatient" }]}
      />
      <FilterBar action="/staff/billing" resetHref="/staff/billing">
        {f.kind && <input type="hidden" name="kind" value={f.kind} />}
        <FilterField label="Patient"><input name="q" defaultValue={f.q} placeholder="MRN or name" className={inputClass + " w-56"} /></FilterField>
      </FilterBar>
      <Card bodyClassName="p-0">
        {groups.length === 0 ? <EmptyState title="Nothing to invoice">All charges are invoiced.</EmptyState> : (
          <Table caption="Accounts with pending charges">
            <thead><tr><Th>Patient</Th><Th>Encounter</Th><Th>Status</Th><Th align="right">Items</Th><Th align="right">Pending</Th><Th>Oldest</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
            <tbody>
              {groups.map((g) => {
                const accountHref = g.admission ? `/staff/billing/account?admission=${g.admission.id}` : g.visit ? `/staff/billing/account?visit=${g.visit.id}` : "#";
                return (
                  <tr key={`${g.patient.id}-${g.visit?.id ?? ""}-${g.admission?.id ?? ""}`} className="hover:bg-spruce-50/40">
                    <Td><span className="font-medium">{g.patient.lastName.toUpperCase()}, {g.patient.firstName}</span><div className="text-xs text-ink-soft"><IdText>{g.patient.mrn}</IdText></div></Td>
                    <Td>{g.admission ? <>Inpatient <IdText>{g.admission.number}</IdText></> : g.visit ? <>Outpatient <IdText>{g.visit.number}</IdText><div className="text-xs text-muted">{g.visit.department.name}</div></> : "—"}</Td>
                    <Td>{g.admission ? <StatusBadge status={g.admission.status} kind="adm" /> : g.visit ? <StatusBadge status={g.visit.status} kind="visit" /> : null}</Td>
                    <Td align="right" className="tabular-nums">{g.count}</Td>
                    <Td align="right" className="font-medium tabular-nums">{formatMoney(g.totalMinor, loc)}</Td>
                    <Td>{formatDate(g.oldest, loc)}</Td>
                    <Td className="text-right"><Link href={accountHref} className="text-sm font-medium text-spruce-700 hover:underline">Open account</Link></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
