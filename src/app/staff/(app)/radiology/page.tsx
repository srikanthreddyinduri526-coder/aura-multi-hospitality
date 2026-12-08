import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { radiologyQueue } from "@/server/services/radiology";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { ageFrom, formatDateTime, humanize, sexShort } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pagination, Pill, StatusBadge, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";

export const metadata = { title: "Radiology & imaging" };

export default async function RadiologyPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("radiology.work");
  const sp = await searchParams;
  const status = one(sp.status) ?? "OPEN";
  const priority = one(sp.priority) ?? "";
  const q = one(sp.q) ?? "";
  const page = Number(one(sp.page)) || 1;
  const [res, loc] = await Promise.all([load(() => radiologyQueue(actor, { status, priority, q, page })), getLocale()]);

  const base = "/staff/radiology";
  const link = (o: Record<string, string | undefined>) => qs(base, { status, priority: priority || undefined, q: q || undefined, ...o });

  return (
    <>
      <PageHeader
        eyebrow="Diagnostics"
        title="Radiology & imaging worklist"
        subtitle="Patient identification fields only. Schedule scans, record imaging completion, and release verified reports."
      />
      <FilterBar action={base} resetHref={`${base}?status=${status}`}>
        <input type="hidden" name="status" value={status} />
        <FilterField label="Search">
          <input name="q" defaultValue={q} placeholder="Order #, MRN, patient or modality" className={inputClass + " w-64"} />
        </FilterField>
      </FilterBar>

      <Tabs
        current={status}
        hrefFor={(k) => link({ status: k, page: undefined })}
        tabs={[
          { key: "OPEN", label: "Active queue", count: (res.counts.ORDERED ?? 0) + (res.counts.SCHEDULED ?? 0) + (res.counts.IMAGING_DONE ?? 0) + (res.counts.REPORTED ?? 0) },
          { key: "ORDERED", label: "Ordered", count: res.counts.ORDERED ?? 0 },
          { key: "SCHEDULED", label: "Scheduled", count: res.counts.SCHEDULED ?? 0 },
          { key: "IMAGING_DONE", label: "Scan done", count: res.counts.IMAGING_DONE ?? 0 },
          { key: "REPORTED", label: "Reported", count: res.counts.REPORTED ?? 0 },
          { key: "VERIFIED", label: "Verified", count: res.counts.VERIFIED ?? 0 },
          { key: "ALL", label: "All" },
        ]}
      />

      <Card bodyClassName="p-0">
        {res.rows.length === 0 ? (
          <EmptyState title="No radiology orders matching filter" />
        ) : (
          <Table caption="Radiology orders">
            <thead>
              <tr>
                <Th>Order</Th>
                <Th>Patient</Th>
                <Th>Modality / Scan</Th>
                <Th>Encounter</Th>
                <Th>Ordered</Th>
                <Th>Priority</Th>
                <Th>Status</Th>
                <Th><span className="sr-only">Open</span></Th>
              </tr>
            </thead>
            <tbody>
              {res.rows.map((o) => (
                <tr key={o.id}>
                  <Td>
                    <Link href={`/staff/radiology/${o.id}`} className="font-medium text-spruce-700 hover:underline">
                      <IdText>{o.number}</IdText>
                    </Link>
                  </Td>
                  <Td>
                    <span className="font-medium">{o.patient.lastName.toUpperCase()}, {o.patient.firstName}</span>
                    <div className="text-xs text-muted">
                      <IdText>{o.patient.mrn}</IdText> · {ageFrom(o.patient.dateOfBirth)}y · {sexShort(o.patient.sex)}
                    </div>
                  </Td>
                  <Td>
                    <span className="font-medium">{o.modality.name}</span>
                    <div className="text-xs text-muted">
                      {humanize(o.modality.modalityType)} · {o.modality.bodyPart}
                      {o.contrastRequired && <> · <Pill tone="attention">Contrast</Pill></>}
                    </div>
                  </Td>
                  <Td className="text-xs"><IdText>{o.admission?.number ?? o.visit?.number ?? "—"}</IdText></Td>
                  <Td className="whitespace-nowrap text-xs">
                    {formatDateTime(o.orderedAt, loc)}
                    <div className="text-muted">{res.orderers[o.orderedById] ?? ""}</div>
                  </Td>
                  <Td><StatusBadge status={o.priority} kind="prio" /></Td>
                  <Td><StatusBadge status={o.status} kind="rad" /></Td>
                  <Td className="text-right">
                    <Link href={`/staff/radiology/${o.id}`} className="text-sm font-medium text-spruce-700 hover:underline">Open</Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Pagination page={res.page} total={res.total} pageSize={res.pageSize} hrefFor={(p) => link({ page: String(p) })} />
    </>
  );
}
