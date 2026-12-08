import Link from "next/link";
import { requirePatient } from "@/server/actor";
import { myHistory } from "@/server/services/portal";
import { getLocale } from "@/server/settings";
import { formatDate } from "@/lib/format";
import { Card, EmptyState, StatusBadge } from "@/components/ui";

export const metadata = { title: "Visits and stays" };

export default async function History() {
  const actor = await requirePatient();
  const [{ visits, admissions }, loc] = await Promise.all([myHistory(actor), getLocale()]);
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Visits and stays</h1>
      <div className="space-y-4">
        <Card title="Hospital stays" bodyClassName="p-0">
          {admissions.length === 0 ? <EmptyState title="No hospital stays" /> : (
            <ul className="divide-y divide-line">
              {admissions.map((a) => (
                <li key={a.id}>
                  <Link href={`/patient/history/stay/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-spruce-50/50">
                    <div>
                      <p className="font-medium">{a.department.name} · {a.attending.displayName}</p>
                      <p className="text-xs text-ink-soft">{formatDate(a.admittedAt, loc)}{a.dischargedAt ? ` – ${formatDate(a.dischargedAt, loc)}` : " – now"} · {a._count.documents} document(s) · {a._count.invoices} bill(s)</p>
                    </div>
                    <StatusBadge status={a.status} kind="adm" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Outpatient visits" bodyClassName="p-0">
          {visits.length === 0 ? <EmptyState title="No visits yet" /> : (
            <ul className="divide-y divide-line">
              {visits.map((v) => (
                <li key={v.id}>
                  <Link href={`/patient/history/visit/${v.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-spruce-50/50">
                    <div>
                      <p className="font-medium">{v.department.name}{v.clinician && ` · ${v.clinician.displayName}`}</p>
                      <p className="text-xs text-ink-soft">{formatDate(v.arrivedAt, loc)} · {v._count.documents} document(s) · {v._count.invoices} bill(s)</p>
                    </div>
                    <StatusBadge status={v.status} kind="visit" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
