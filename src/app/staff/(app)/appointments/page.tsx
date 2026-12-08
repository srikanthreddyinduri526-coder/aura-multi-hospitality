import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { listAppointments, listClinicians, listDepartments } from "@/server/services/outpatient";
import { getLocale } from "@/server/settings";
import { load, one, pageNum, type SP } from "@/server/page";
import { formatDateTime, hospitalDateKey } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pagination, SortTh, StatusBadge, Table, Td, Th, inputClass, qs, selectClass, Tabs } from "@/components/ui";

export const metadata = { title: "Appointments" };

const STATUSES = ["REQUESTED", "PROPOSED", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "DECLINED"];

export default async function Appointments({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("appointment.manage");
  const sp = await searchParams;
  const loc = await getLocale();
  const f = {
    status: one(sp.status) ?? "",
    departmentId: one(sp.departmentId) ?? "",
    clinicianId: one(sp.clinicianId) ?? "",
    date: one(sp.date) ?? "",
    q: one(sp.q) ?? "",
    sort: (one(sp.sort) as "time" | "requested" | "patient") ?? "time",
  };
  const [data, depts, clinicians] = await Promise.all([
    load(() => listAppointments(actor, { ...f, page: pageNum(sp.page) })),
    listDepartments({ appointmentsOnly: true }),
    listClinicians(),
  ]);
  const href = (o: Record<string, string | number | undefined>) => qs("/staff/appointments", { ...f, ...o });
  const today = hospitalDateKey(new Date(), loc.timezone);
  const view = f.status === "OPEN" ? "open" : f.date === today && !f.status ? "today" : "all";
  return (
    <>
      <PageHeader title="Appointments" subtitle="Requests from the patient portal and the clinic schedule. Confirmed bookings cannot overlap for the same clinician." />
      <Tabs
        current={view}
        hrefFor={(k) => (k === "open" ? "/staff/appointments?status=OPEN&sort=requested" : k === "today" ? `/staff/appointments?date=${today}` : "/staff/appointments")}
        tabs={[{ key: "open", label: "Requests to action" }, { key: "today", label: "Today's schedule" }, { key: "all", label: "All" }]}
      />
      <Card bodyClassName="p-0">
        <FilterBar action="/staff/appointments" resetHref="/staff/appointments">
          <FilterField label="Patient">
            <input name="q" defaultValue={f.q} className={inputClass + " w-48"} placeholder="MRN or name" />
          </FilterField>
          <FilterField label="Status">
            <select name="status" defaultValue={f.status} className={selectClass + " w-44"}>
              <option value="">Any</option>
              <option value="OPEN">Open requests</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ").toLowerCase()}</option>)}
            </select>
          </FilterField>
          <FilterField label="Department">
            <select name="departmentId" defaultValue={f.departmentId} className={selectClass + " w-44"}>
              <option value="">Any</option>
              {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </FilterField>
          <FilterField label="Clinician">
            <select name="clinicianId" defaultValue={f.clinicianId} className={selectClass + " w-44"}>
              <option value="">Any</option>
              {clinicians.map((c) => <option key={c.id} value={c.id}>{c.displayName}</option>)}
            </select>
          </FilterField>
          <FilterField label="Date">
            <input type="date" name="date" defaultValue={f.date} className={inputClass + " w-40"} />
          </FilterField>
          <input type="hidden" name="sort" value={f.sort} />
        </FilterBar>
        {data.rows.length === 0 ? <EmptyState title="No appointments match these filters" /> : (
          <Table caption="Appointments">
            <thead>
              <tr>
                <SortTh label="When" sortKey="time" current={f.sort} hrefFor={(s) => href({ sort: s })} />
                <SortTh label="Patient" sortKey="patient" current={f.sort} hrefFor={(s) => href({ sort: s })} />
                <Th>Department</Th>
                <Th>Clinician</Th>
                <Th>Reason</Th>
                <Th>Status</Th>
                <SortTh label="Requested" sortKey="requested" current={f.sort} hrefFor={(s) => href({ sort: s })} />
                <Th><span className="sr-only">Next action</span></Th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((a) => (
                <tr key={a.id} className="hover:bg-spruce-50/40">
                  <Td className="whitespace-nowrap">
                    {a.scheduledStart ? formatDateTime(a.scheduledStart, loc) : <span className="text-ink-soft">Prefers {formatDateTime(a.preferredStart, loc)}</span>}
                  </Td>
                  <Td>
                    <Link href={`/staff/patients/${a.patient.id}`} className="font-medium hover:underline">{a.patient.lastName.toUpperCase()}, {a.patient.firstName}</Link>
                    <div><IdText>{a.patient.mrn}</IdText></div>
                  </Td>
                  <Td>{a.department.name}</Td>
                  <Td>{a.clinician?.displayName ?? "—"}</Td>
                  <Td className="max-w-56 truncate" >{a.reason}</Td>
                  <Td><StatusBadge status={a.status} kind="appt" /></Td>
                  <Td className="text-xs text-ink-soft">{formatDateTime(a.createdAt, loc)}<div>{a.source === "PORTAL" ? "Portal" : "Reception"}</div></Td>
                  <Td className="text-right">
                    <Link href={`/staff/appointments/${a.id}`} className="whitespace-nowrap text-sm font-medium text-spruce-700 hover:underline">
                      {a.status === "REQUESTED" ? "Review request" : a.status === "CONFIRMED" ? "Check in" : "Open"}
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination page={data.page} pageSize={data.pageSize} total={data.total} hrefFor={(p) => href({ page: p })} />
      </Card>
    </>
  );
}
