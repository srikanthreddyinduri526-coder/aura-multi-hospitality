import Link from "next/link";
import { BedDouble } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { prisma } from "@/server/db";
import { listAdmissions } from "@/server/services/inpatient";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { ageFrom, formatDateTime, minutesSince, sexShort } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, LinkButton, PageHeader, Pagination, StatusBadge, Table, Tabs, Td, Th, inputClass, qs, selectClass } from "@/components/ui";

export const metadata = { title: "Inpatients" };

export default async function Inpatients({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["bed.view", "chart.view"]);
  const sp = await searchParams;
  const f = { status: one(sp.status) ?? "ACTIVE", wardId: one(sp.wardId) ?? "", q: one(sp.q) ?? "" };
  const [data, wards, loc] = await Promise.all([
    load(() => listAdmissions(actor, { ...f, page: pageNum(sp.page) })),
    prisma.ward.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    getLocale(),
  ]);
  const href = (o: Record<string, string | number | undefined>) => qs("/staff/inpatients", { ...f, ...o });
  return (
    <>
      <PageHeader
        title="Inpatients"
        subtitle="Current admissions with ward, bed and attending clinician."
        actions={actor.perms.has("admission.admit") && <LinkButton href="/staff/patients" variant="primary" icon={BedDouble}>Admit: find patient</LinkButton>}
      />
      <Tabs current={f.status} hrefFor={(k) => qs("/staff/inpatients", { status: k })} tabs={[{ key: "ACTIVE", label: "Admitted" }, { key: "DISCHARGED", label: "Discharged" }]} />
      <Card bodyClassName="p-0">
        <FilterBar action="/staff/inpatients" resetHref={`/staff/inpatients?status=${f.status}`}>
          <input type="hidden" name="status" value={f.status} />
          <FilterField label="Patient / admission"><input name="q" defaultValue={f.q} className={inputClass + " w-52"} placeholder="MRN, name or IP number" /></FilterField>
          {f.status === "ACTIVE" && (
            <FilterField label="Ward">
              <select name="wardId" defaultValue={f.wardId} className={selectClass + " w-44"}>
                <option value="">All wards</option>
                {wards.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </FilterField>
          )}
        </FilterBar>
        {data.rows.length === 0 ? <EmptyState title="No admissions match" /> : (
          <Table caption="Admissions">
            <thead>
              <tr><Th>Ward / bed</Th><Th>Patient</Th><Th>Admission</Th><Th>Attending</Th><Th>{f.status === "ACTIVE" ? "Admitted" : "Discharged"}</Th><Th>Length of stay</Th><Th>Status</Th><Th><span className="sr-only">Open</span></Th></tr>
            </thead>
            <tbody>
              {data.rows.map((a) => {
                const bed = a.bedAssignments[0]?.bed;
                const days = Math.max(1, Math.ceil(minutesSince(a.admittedAt, a.dischargedAt ?? new Date()) / 1440));
                return (
                  <tr key={a.id} className="hover:bg-spruce-50/40">
                    <Td className="whitespace-nowrap">{bed ? <><span className="font-medium">{bed.label}</span><div className="text-xs text-ink-soft">{bed.room.ward.name}</div></> : "—"}</Td>
                    <Td>
                      <span className="font-medium">{a.patient.lastName.toUpperCase()}, {a.patient.firstName}</span>
                      <div className="text-xs text-ink-soft"><IdText>{a.patient.mrn}</IdText> · {ageFrom(a.patient.dateOfBirth)} {sexShort(a.patient.sex)}</div>
                    </Td>
                    <Td><IdText>{a.number}</IdText><div className="max-w-52 truncate text-xs text-ink-soft">{a.reason}</div></Td>
                    <Td>{a.attending.displayName}<div className="text-xs text-ink-soft">{a.department.name}</div></Td>
                    <Td className="whitespace-nowrap">{formatDateTime(f.status === "ACTIVE" ? a.admittedAt : a.dischargedAt, loc)}</Td>
                    <Td className="tabular-nums">{days} day{days > 1 ? "s" : ""}</Td>
                    <Td><StatusBadge status={a.status} kind="adm" /></Td>
                    <Td className="whitespace-nowrap text-right">
                      <Link href={`/staff/inpatients/${a.id}`} className="text-sm font-medium text-spruce-700 hover:underline">Open</Link>
                      {actor.perms.has("chart.view") && <> · <Link href={`/staff/chart/${a.patient.id}?ctx=adm:${a.id}`} className="text-sm font-medium text-spruce-700 hover:underline">Chart</Link></>}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={(p) => href({ page: p })} />
      </Card>
    </>
  );
}
