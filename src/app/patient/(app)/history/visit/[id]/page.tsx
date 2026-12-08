import Link from "next/link";
import { FileText } from "lucide-react";
import { requirePatient } from "@/server/actor";
import { myVisit } from "@/server/services/portal";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { Card, StatusBadge } from "@/components/ui";

export const metadata = { title: "Visit" };

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePatient();
  const { id } = await params;
  const [v, loc] = await Promise.all([load(() => myVisit(actor, id), "/patient/sign-in"), getLocale()]);
  return (
    <>
      <Link href="/patient/history" className="mb-2 inline-block text-sm text-spruce-700 hover:underline">← Visits and stays</Link>
      <p className="text-sm text-ink-soft">Outpatient visit · <span className="id-mono">{v.number}</span></p>
      <h1 className="mb-4 text-2xl font-semibold">{v.department.name} — {formatDate(v.arrivedAt, loc)}</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Visit">
          <dl className="space-y-2 text-sm">
            <div><dt className="text-xs text-muted">Status</dt><dd><StatusBadge status={v.status} kind="visit" /></dd></div>
            <div><dt className="text-xs text-muted">Seen by</dt><dd>{v.clinician ? `${v.clinician.displayName}${v.clinician.title ? `, ${v.clinician.title}` : ""}` : "—"}</dd></div>
            <div><dt className="text-xs text-muted">Arrived</dt><dd>{formatDateTime(v.arrivedAt, loc)}</dd></div>
            <div><dt className="text-xs text-muted">Reason</dt><dd>{v.reason}</dd></div>
          </dl>
        </Card>
        <Card title="Documents shared with you">
          {v.documents.length === 0 ? <p className="text-sm text-ink-soft">None shared for this visit.</p> : (
            <ul className="space-y-2 text-sm">
              {v.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2">
                  <Link href={`/patient/documents/${d.id}`} className="inline-flex items-center gap-1.5 font-medium text-spruce-800 hover:underline"><FileText className="size-4" aria-hidden />{d.title}</Link>
                  <span className="text-xs text-muted">{humanize(d.type)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {v.invoices.length > 0 && (
          <Card title="Bills" className="md:col-span-2">
            <ul className="divide-y divide-line text-sm">
              {v.invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/patient/bills/invoices/${i.id}`} className="id-mono font-medium text-spruce-800 hover:underline">{i.number}</Link>
                  <span className="tabular-nums">{formatMoney(i.totalMinor, loc)} · balance {formatMoney(i.totalMinor - i.paidMinor, loc)}</span>
                  <StatusBadge status={i.status} kind="inv" />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
