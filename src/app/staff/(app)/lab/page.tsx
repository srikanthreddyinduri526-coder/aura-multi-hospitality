import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { labQueue } from "@/server/services/lab";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { ageFrom, formatDateTime, minutesSince, sexShort } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pagination, StatusBadge, Table, Tabs, Td, Th, inputClass, qs, selectClass } from "@/components/ui";

export const metadata = { title: "Lab worklist" };

const NEXT: Record<string, string> = {
  ORDERED: "Collect sample",
  COLLECTED: "Start processing",
  IN_PROGRESS: "Enter result",
  AWAITING_REVIEW: "Review & release",
  RELEASED: "View",
  CANCELLED: "View",
};

export default async function LabWorklist({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("lab.work");
  const sp = await searchParams;
  const f = {
    status: one(sp.status) ?? "OPEN",
    priority: one(sp.priority) ?? "",
    q: one(sp.q) ?? "",
    sort: (one(sp.sort) as "oldest" | "newest" | "priority") ?? "priority",
  };
  const [data, loc] = await Promise.all([load(() => labQueue(actor, { ...f, page: pageNum(sp.page) })), getLocale()]);
  const href = (o: Record<string, string | number | undefined>) => qs("/staff/lab", { ...f, ...o });
  const c = data.counts;
  return (
    <>
      <PageHeader title="Lab worklist" subtitle="Collect, process, enter and release results. A second person must review each result before the clinician sees it." />
      <Tabs
        current={f.status}
        hrefFor={(k) => href({ status: k, page: undefined })}
        tabs={[
          { key: "OPEN", label: "All open" },
          { key: "ORDERED", label: "To collect", count: c.ORDERED ?? 0 },
          { key: "COLLECTED", label: "Collected", count: c.COLLECTED ?? 0 },
          { key: "IN_PROGRESS", label: "In progress", count: c.IN_PROGRESS ?? 0 },
          { key: "AWAITING_REVIEW", label: "Awaiting review", count: c.AWAITING_REVIEW ?? 0 },
          { key: "RELEASED", label: "Released" },
          { key: "ALL", label: "All" },
        ]}
      />
      <FilterBar action="/staff/lab" resetHref={`/staff/lab?status=${f.status}`}>
        <input type="hidden" name="status" value={f.status} />
        <FilterField label="Search">
          <input name="q" defaultValue={f.q} placeholder="Order no., MRN, name or test" className={inputClass + " w-64"} />
        </FilterField>
        <FilterField label="Priority">
          <select name="priority" defaultValue={f.priority} className={selectClass}>
            <option value="">Any</option>
            <option value="EMERGENCY">Emergency</option>
            <option value="URGENT">Urgent</option>
            <option value="ROUTINE">Routine</option>
          </select>
        </FilterField>
        <FilterField label="Sort">
          <select name="sort" defaultValue={f.sort} className={selectClass}>
            <option value="priority">Priority, then oldest</option>
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
          </select>
        </FilterField>
      </FilterBar>
      <Card bodyClassName="p-0">
        {data.rows.length === 0 ? <EmptyState title="Nothing here">No lab orders match these filters.</EmptyState> : (
          <Table caption="Lab orders">
            <thead><tr><Th>Order</Th><Th>Patient</Th><Th>Test</Th><Th>Location</Th><Th>Priority</Th><Th>Ordered</Th><Th>Status</Th><Th><span className="sr-only">Next</span></Th></tr></thead>
            <tbody>
              {data.rows.map((o) => {
                const bed = o.admission?.bedAssignments[0]?.bed;
                return (
                  <tr key={o.id} className="hover:bg-spruce-50/40">
                    <Td><Link href={`/staff/lab/${o.id}`} className="hover:underline"><IdText>{o.number}</IdText></Link></Td>
                    <Td>
                      <span className="font-medium">{o.patient.lastName.toUpperCase()}, {o.patient.firstName}</span>
                      <div className="text-xs text-ink-soft"><IdText>{o.patient.mrn}</IdText> · {ageFrom(o.patient.dateOfBirth)} {sexShort(o.patient.sex)}</div>
                    </Td>
                    <Td>{o.test.name}<div className="text-xs text-muted">{o.test.specimen}</div></Td>
                    <Td>{bed ? `${bed.room.ward.name} / ${bed.label}` : o.visit ? `OPD ${o.visit.number}` : o.admission?.number ?? "—"}</Td>
                    <Td><StatusBadge status={o.priority} kind="prio" /></Td>
                    <Td className="whitespace-nowrap">{formatDateTime(o.orderedAt, loc)}<div className="text-xs text-muted">{data.orderers[o.orderedById] ?? ""}{o.status === "ORDERED" && ` · ${minutesSince(o.orderedAt)} min ago`}</div></Td>
                    <Td><StatusBadge status={o.status} kind="lab" /></Td>
                    <Td className="text-right"><Link href={`/staff/lab/${o.id}`} className="whitespace-nowrap text-sm font-medium text-spruce-700 hover:underline">{NEXT[o.status]}</Link></Td>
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
