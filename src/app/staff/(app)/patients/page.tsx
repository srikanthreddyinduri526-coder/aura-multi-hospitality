import Link from "next/link";
import { UserPlus } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { searchPatients } from "@/server/services/patients";
import { load, one, pageNum, type SP } from "@/server/page";
import { ageFrom, sexShort, formatCalendarDate, formatDate } from "@/lib/format";
import { getLocale } from "@/server/settings";
import { Card, EmptyState, FilterBar, FilterField, IdText, LinkButton, Notice, PageHeader, Pagination, Pill, SortTh, Table, Td, Th, inputClass, qs, StatusBadge } from "@/components/ui";

export const metadata = { title: "Patients" };

export default async function PatientsPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["patient.search", "chart.view"]);
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const sort = (one(sp.sort) as "name" | "mrn" | "recent") ?? "name";
  const [data, loc] = await Promise.all([load(() => searchPatients(actor, { q, page: pageNum(sp.page), sort })), getLocale()]);
  // Arriving from the bed board: carry the chosen bed through to the admission form.
  const admitBed = actor.perms.has("admission.admit") ? one(sp.admitBed) : undefined;
  const href = (o: Record<string, string | number | undefined>) => qs("/staff/patients", { q, sort, admitBed, ...o });
  const clinical = actor.perms.has("chart.view");
  return (
    <>
      <PageHeader
        title="Patients"
        subtitle={clinical && !actor.perms.has("patient.register") ? "Patients within your care scope." : "Search by medical record number, name or phone."}
        actions={actor.perms.has("patient.register") && <LinkButton href="/staff/patients/new" variant="primary" icon={UserPlus}>Register patient</LinkButton>}
      />
      {admitBed && (
        <div className="mb-4">
          <Notice tone="info" title="Admitting to a selected bed">
            Find the patient, then choose <strong>Admit here</strong>. The bed you picked on the bed board is preselected on the admission form.{" "}
            <Link href="/staff/beds" className="underline">Back to bed board</Link>
          </Notice>
        </div>
      )}
      <Card bodyClassName="p-0">
        <FilterBar action="/staff/patients" resetHref={qs("/staff/patients", { admitBed })}>
          <FilterField label="Search">
            <input name="q" defaultValue={q} className={inputClass + " w-72"} placeholder="MRN, name or phone" autoFocus={!q} />
          </FilterField>
          <input type="hidden" name="sort" value={sort} />
          {admitBed && <input type="hidden" name="admitBed" value={admitBed} />}
        </FilterBar>
        {data.rows.length === 0 ? (
          <EmptyState title={q ? `No patients match “${q}”` : "No patients yet"}>
            {actor.perms.has("patient.register") && q && <Link href="/staff/patients/new" className="text-spruce-700 underline">Register a new patient</Link>}
          </EmptyState>
        ) : (
          <Table caption="Patients">
            <thead>
              <tr>
                <SortTh label="Patient" sortKey="name" current={sort} hrefFor={(s) => href({ sort: s })} />
                <SortTh label="MRN" sortKey="mrn" current={sort} hrefFor={(s) => href({ sort: s })} />
                <Th>Age / sex</Th>
                <Th>Date of birth</Th>
                <Th>Phone</Th>
                <Th>Current</Th>
                <SortTh label="Registered" sortKey="recent" current={sort} hrefFor={(s) => href({ sort: s })} />
                <Th><span className="sr-only">Actions</span></Th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((p) => (
                <tr key={p.id} className="hover:bg-spruce-50/40">
                  <Td>
                    <Link href={`/staff/patients/${p.id}`} className="font-medium text-ink hover:underline">
                      {p.lastName.toUpperCase()}, {p.firstName}
                    </Link>
                    {p.account && <span className="ml-1.5 text-[0.7rem] text-muted">· portal</span>}
                  </Td>
                  <Td><IdText>{p.mrn}</IdText></Td>
                  <Td>{ageFrom(p.dateOfBirth)} · {sexShort(p.sex)}</Td>
                  <Td>{formatCalendarDate(p.dateOfBirth)}</Td>
                  <Td>{p.phone}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {p.admissions.map((a) => <StatusBadge key={a.id} status="ACTIVE" kind="adm" label={`Inpatient ${a.number}`} />)}
                      {p.visits.map((v) => <StatusBadge key={v.id} status={v.status} kind="visit" />)}
                      {!p.admissions.length && !p.visits.length && <Pill tone="muted">—</Pill>}
                    </div>
                  </Td>
                  <Td className="text-xs text-ink-soft">{formatDate(p.createdAt, loc)}</Td>
                  <Td className="text-right">
                    {admitBed ? (
                      p.admissions.length ? (
                        <span className="text-xs text-muted">Already admitted</span>
                      ) : (
                        <LinkButton href={qs("/staff/inpatients/new", { patientId: p.id, bedId: admitBed })} size="sm" variant="secondary">Admit here</LinkButton>
                      )
                    ) : clinical ? (
                      <LinkButton href={`/staff/chart/${p.id}`} size="sm" variant="ghost">Open chart</LinkButton>
                    ) : (
                      <LinkButton href={`/staff/patients/${p.id}`} size="sm" variant="ghost">Open</LinkButton>
                    )}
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
